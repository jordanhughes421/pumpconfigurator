import { Loading } from '../components/Loading';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { useTabParam } from '../lib/tabParam';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { humanize, count } from '../lib/labels';
import { confirmDialog } from '../components/ConfirmDialog';
import { HydraulicsSection } from '../components/HydraulicsSection';
import { ConstructionsSection } from '../components/ConstructionsSection';
import { MiscItemsSection } from '../components/MiscItems';
import { ModelHistory } from '../components/ModelHistory';
import { DataSheetSetup } from '../components/DataSheetSetup';
import { CertificationData } from '../components/CertificationData';
import { DoeSection } from '../components/DoeSection';
import { DocumentLinks, DocumentRef, type DocumentRow } from '../components/DocumentLinks';
import { MoreMenu } from '../components/MoreMenu';
import { SectionTabs } from '../components/catalog/SectionTabs';
import { Check, Facts, ROW_ACTION } from '../components/catalog/fields';
import { useSalesView } from '../stores/viewModeStore';
import { useDocumentTitle } from '../lib/useDocumentTitle';

// Parts list of one pump model: which part types of its pump type the model uses,
// how many, and which materials are allowed for each part.

interface PartMaterial {
  material_id: string;
  material_code: string;
  common_name: string;
  material_group: string;
  is_default: boolean;
  is_standard: boolean;
  part_id?: string | null;
  part_number?: string | null;
  generated_number?: string | null;
  external_number?: string | null;
  pattern_number?: string | null;
  revision?: string | null;
  shared_from?: { part_id: string; model_id: string; model_code: string } | null;
  used_by_models?: number;
}

interface NumberClash { part: string; number: string; model_code: string | null; can_share: boolean }
interface NumbersResult extends PartsList {
  created: number;
  shared: number;
  suffixed: number;
  needs_choice?: { message: string; clashes: NumberClash[] };
}

interface ModelPart {
  id: string;
  component_def_id: string;
  component_key: string;
  display_name: string;
  is_wetted: boolean;
  is_per_stage: boolean;
  is_required: boolean;
  usage: 'standard' | 'optional' | 'not_used';
  quantity: number;
  spare_class: string | null;
  materials_source: 'hi_type' | 'model';
  materials: PartMaterial[];
  hi_type_materials: PartMaterial[];
}

interface PartsList {
  model: { id: string; model_code: string; hi_type_code: string };
  built: boolean;
  parts: ModelPart[];
  missing_part_types: { component_def_id: string; component_key: string; display_name: string }[];
}

interface CatalogMaterial {
  id: string;
  materialCode: string;
  commonName: string;
  materialGroup: string;
}

const USAGE_LABELS: Record<ModelPart['usage'], string> = {
  standard: 'Standard',
  optional: 'Optional',
  not_used: 'Not used',
};

const SPARE_LABELS: Record<string, string> = {
  '': 'Not a spare',
  commissioning: 'Start-up',
  operating: 'Two-year operating',
  capital: 'Capital',
};

const selectClass = 'field py-1.5 disabled:bg-ground disabled:text-ink-muted';

export function ModelSetupPage() {
  const { modelId } = useParams<{ modelId: string }>();
  const base = `/api/pumps/models/${modelId}/parts`;
  const [list, setList] = useState<PartsList | null>(null);
  useDocumentTitle(list ? `Model setup ${list.model.model_code}` : 'Model setup');
  const [allMaterials, setAllMaterials] = useState<CatalogMaterial[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openPart, setOpenPart] = useState<string | null>(null);
  const [openNumbers, setOpenNumbers] = useState<string | null>(null);
  const [clash, setClash] = useState<NumbersResult['needs_choice'] | null>(null);
  // The open tab is in the address (?tab=history); links from the configurator and the BOM name the tab they are about.
  const [view, searchFor] = useTabParam(VIEWS.map(([key]) => key), 'parts', 'view');
  const navigate = useNavigate();
  const simple = useSalesView();
  const folded = (key: string) => simple && EXTRA_VIEWS.includes(key) && key !== view;

  useEffect(() => {
    setList(null);
    setError(null);
    apiGet<PartsList>(base).then(setList).catch((e: Error) => setError(e.message));
    apiGet<CatalogMaterial[]>('/api/materials').then(setAllMaterials).catch(() => setAllMaterials([]));
  }, [base]);

  // Every change returns the fresh parts list
  const run = useCallback(async (action: () => Promise<PartsList>) => {
    setBusy(true);
    setError(null);
    try {
      setList(await action());
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const build = () => run(() => apiPost<PartsList>(`${base}/build`, {}));
  const updatePart = (partId: string, change: Record<string, unknown>) =>
    run(() => apiPut<PartsList>(`${base}/${partId}`, change));

  if (error && !list) {
    return (
      <div>
        <ModelTrail />
        <p className="text-sm text-bad mt-4">Could not load this model: {error}</p>
      </div>
    );
  }
  if (!list) return <Loading>Loading parts list...</Loading>;

  const customized = list.parts.filter(p => p.materials_source === 'model').length;
  const usedMaterials = list.parts.filter(p => p.usage !== 'not_used').flatMap(p => p.materials);
  const unnumbered = usedMaterials.filter(m => !m.part_number).length;
  const generateNumbers = (onClash?: 'share' | 'suffix') => run(async () => {
    const r = await apiPost<NumbersResult>(`${base}/numbers`, onClash ? { on_clash: onClash } : {});
    setClash(r.needs_choice ?? null);
    return r;
  });
  const updateNumber = (partId: string, change: Record<string, unknown>) =>
    run(() => apiPut<PartsList>(`/api/pumps/parts/${partId}`, change));

  return (
    <div>
      <ModelTrail modelId={modelId} code={list.model.model_code} view={VIEWS.find(([key]) => key === view)![1]} />
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <h1 className="text-2xl font-bold text-ink">{list.model.model_code}</h1>
          <p className="text-sm text-ink-soft">Model setup for a pump of type {list.model.hi_type_code}</p>
        </div>
        {/* The other places this model's data lives. */}
        <nav aria-label="More for this model" className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <Link to="/catalog?tab=pumps" state={{ model: modelId }} className="link">Sizes and curves</Link>
          <Link to={`/geometry/models/${modelId}`} className="link">Geometry</Link>
          <Link to={`/geometry/models/${modelId}/scale`} className="link">Scale to a new size</Link>
          <Link to="/catalog?tab=prices" className="link">Prices</Link>
        </nav>
      </div>
      <SectionTabs label="Model setup sections" moreLabel="More model setup tabs" active={view} searchFor={searchFor as (key: string) => string}
        tabs={VIEWS.filter(([key]) => !folded(key))} folded={VIEWS.filter(([key]) => folded(key))} />

      {view === 'hydraulics' && modelId && <HydraulicsSection modelId={modelId} />}
      {view === 'misc' && modelId && <MiscItemsSection modelId={modelId} />}
      {view === 'datasheets' && modelId && <DataSheetSetup modelId={modelId} />}
      {view === 'certification' && modelId && <CertificationData modelId={modelId} onGoToParts={() => navigate({ search: searchFor('parts') })} />}
      {view === 'doe' && modelId && <DoeSection modelId={modelId} />}
      {view === 'history' && modelId && <ModelHistory modelId={modelId} onRestored={() => apiGet<PartsList>(base).then(setList).catch(() => {})} />}
      {view === 'constructions' && modelId && <ConstructionsSection modelId={modelId} onGoToParts={() => navigate({ search: searchFor('parts') })} />}

      {view === 'parts' && error && <p className="text-sm text-bad mb-3" role="alert">{error}</p>}

      {view !== 'parts' ? null : !list.built ? (
        <div className="card max-w-2xl p-5 sm:p-6">
          <h2 className="mb-1 text-lg font-semibold text-ink">This model has no parts list yet</h2>
          <p className="mb-5 text-sm text-ink-soft">
            Building it adds the {list.missing_part_types.length} part types of pump type {list.model.hi_type_code}.
            You can then switch off parts the model does not use and set quantities and materials.
          </p>
          <button
            onClick={build}
            disabled={busy}
            className="btn btn-primary"
          >
            {busy ? 'Building...' : 'Build parts list'}
          </button>
        </div>
      ) : (
        <>
          {list.missing_part_types.length > 0 && (
            <div className="mb-5 flex flex-wrap items-center gap-3 rounded bg-warn-soft px-4 py-3">
              <p className="text-sm text-warn flex-1 min-w-[14rem]">
                {list.missing_part_types.length} part type{list.missing_part_types.length === 1 ? ' has' : 's have'} been
                added to pump type {list.model.hi_type_code} since this list was built:{' '}
                {list.missing_part_types.map(m => m.display_name).join(', ')}.
              </p>
              <button onClick={build} disabled={busy} className="btn btn-primary btn-sm">
                Add to this model
              </button>
            </div>
          )}

          <div className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-3">
            <div className="max-w-3xl text-sm">
              <h2 className="text-lg font-semibold text-ink">
                {unnumbered === 0
                  ? `${count(list.parts.length, 'part')}, all with a part number`
                  : `${count(list.parts.length, 'part')}, ${unnumbered} of ${usedMaterials.length} part and material combinations without a number`}
              </h2>
              <p className="mt-0.5 text-ink-soft">
                {customized === 0
                  ? 'Every part offers the materials of its pump type, until you give it a list of its own.'
                  : `${count(customized, 'part')} ${customized === 1 ? 'has its' : 'have their'} own material list. The others offer the materials of the pump type.`}
              </p>
            </div>
            <div className="ml-auto flex items-center gap-2 max-sm:w-full max-sm:justify-end">
              {unnumbered > 0 && (
                <button onClick={() => generateNumbers()} disabled={busy} className="btn btn-primary">
                  Generate {unnumbered} part number{unnumbered === 1 ? '' : 's'}
                </button>
              )}
              <MoreMenu label="More for the parts list" button={<>More <span aria-hidden="true">▾</span></>} buttonClassName="btn" items={[
                { label: 'Import parts lists', onClick: () => navigate('/catalog?tab=import', { state: { importKind: 'parts_list' } }) },
                { label: 'Import part numbers', onClick: () => navigate('/catalog?tab=import', { state: { importKind: 'part_numbers' } }) },
                { label: 'Change the numbering pattern', to: '/catalog?tab=part-numbers' },
              ]} />
            </div>
          </div>

          {clash && (
            <div className="mb-5 rounded bg-warn-soft p-4" role="alert">
              <p className="mb-1 text-sm font-semibold text-warn">{clash.message}</p>
              <p className="mb-3 text-sm text-ink-soft">
                The numbering pattern gives these parts the same number as parts of another model:{' '}
                {clash.clashes.slice(0, 4).map(c => `${c.part} (${c.number})`).join('; ')}
                {clash.clashes.length > 4 ? `; and ${clash.clashes.length - 4} more` : ''}.
              </p>
              <div className="flex flex-wrap gap-2">
                {clash.clashes.some(c => c.can_share) && (
                  <button onClick={() => generateNumbers('share')} disabled={busy} className="btn btn-primary">
                    They are the same parts: share them
                  </button>
                )}
                <button onClick={() => generateNumbers('suffix')} disabled={busy} className="btn">
                  They are different parts: add a suffix
                </button>
                <button onClick={() => setClash(null)} className="btn">Cancel</button>
              </div>
              <p className="text-xs text-ink-muted mt-2">
                Either choice can be changed per part afterwards under Part numbers: share one part, stop sharing it, or type its own number.
              </p>
            </div>
          )}

          <div className="card divide-y divide-line">
            <div aria-hidden="true" className={`hidden gap-x-4 px-4 py-2.5 text-xs font-medium text-ink-muted md:grid ${PART_COLUMNS}`}>
              <span>Part</span><span>Use</span><span>Quantity</span><span>Spare part</span><span>Materials</span><span />
            </div>
            {list.parts.map(part => (
              <PartRow
                key={part.id}
                part={part}
                busy={busy}
                open={openPart === part.id}
                onToggle={() => { setOpenPart(openPart === part.id ? null : part.id); setOpenNumbers(null); }}
                numbersOpen={openNumbers === part.id}
                onToggleNumbers={() => { setOpenNumbers(openNumbers === part.id ? null : part.id); setOpenPart(null); }}
                onUpdateNumber={updateNumber}
                modelId={list.model.id}
                onList={setList}
                onUpdate={change => updatePart(part.id, change)}
                allMaterials={allMaterials}
                onSaveMaterials={async materials => {
                  const ok = await run(() => apiPut<PartsList>(`${base}/${part.id}/materials`, { materials }));
                  if (ok) setOpenPart(null);
                }}
                onResetMaterials={async () => {
                  const yes = await confirmDialog(
                    `Go back to the pump type's material list for ${part.display_name}? The model's own list is discarded.`,
                    'Reset'
                  );
                  if (!yes) return;
                  // apiDelete returns nothing, so reload the list afterwards
                  const ok = await run(async () => {
                    await apiDelete(`${base}/${part.id}/materials`);
                    return apiGet<PartsList>(base);
                  });
                  if (ok) setOpenPart(null);
                }}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

const VIEWS = [['parts', 'Parts and materials'], ['constructions', 'Constructions'], ['hydraulics', 'Impellers and volutes'], ['misc', 'Miscellaneous'], ['datasheets', 'Dimensions and data sheets'], ['certification', 'Certification data'], ['doe', 'DOE compliance'], ['history', 'History']] as const;

// Kept under "More" in the Simple view: most models are set up without them
const EXTRA_VIEWS: string[] = ['misc', 'certification', 'doe'];
const PART_COLUMNS = 'md:grid-cols-[minmax(0,1.5fr)_7.5rem_6rem_10rem_minmax(0,1.2fr)_auto] md:[&>*:last-child]:w-52';

function ModelTrail({ modelId, code, view }: { modelId?: string; code?: string; view?: string }) {
  return (
    <Breadcrumbs items={[
      { label: 'Catalog', to: '/catalog' },
      { label: 'Pumps', to: '/catalog?tab=pumps', state: modelId ? { model: modelId } : undefined },
      ...(code ? [{ label: code, to: `/catalog/models/${modelId}` }, { label: view ?? 'Model setup' }] : [{ label: 'Model setup' }]),
    ]} />
  );
}

function PartRow({
  part, busy, open, onToggle, numbersOpen, onToggleNumbers, onUpdateNumber, modelId, onList, onUpdate, allMaterials, onSaveMaterials, onResetMaterials,
}: {
  part: ModelPart;
  busy: boolean;
  open: boolean;
  onToggle: () => void;
  numbersOpen: boolean;
  onToggleNumbers: () => void;
  onUpdateNumber: (partId: string, change: Record<string, unknown>) => void;
  modelId: string;
  onList: (list: PartsList) => void;
  onUpdate: (change: Record<string, unknown>) => void;
  allMaterials: CatalogMaterial[];
  onSaveMaterials: (materials: { material_id: string; is_default: boolean; is_standard: boolean }[]) => void;
  onResetMaterials: () => void;
}) {
  const simple = useSalesView();
  const notUsed = part.usage === 'not_used';
  const defaultMaterial = part.materials.find(m => m.is_default);

  return (
    <div>
      <div className={`grid grid-cols-2 items-center gap-x-4 gap-y-2 px-4 py-2.5 text-sm ${PART_COLUMNS}`}>
        <div className="col-span-2 min-w-0 md:col-span-1">
          <div className={notUsed ? 'text-ink-muted' : 'font-medium text-ink'}>{part.display_name}</div>
          {!simple && (part.is_wetted || part.is_per_stage || !part.is_required) && (
            <div className="text-xs text-ink-muted">
              <Facts items={[part.is_wetted && 'wetted', part.is_per_stage && 'per stage', !part.is_required && 'optional in pump type']} />
            </div>
          )}
        </div>

        <label>
          <span className="field-label md:sr-only">Use</span>
          <select value={part.usage} disabled={busy} onChange={e => onUpdate({ usage: e.target.value })} className={selectClass}>
            {Object.entries(USAGE_LABELS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </label>

        <label>
          <span className="field-label md:sr-only">{part.is_per_stage ? 'Qty per stage' : 'Qty per pump'}</span>
          <input
            type="number"
            min={1}
            max={999}
            key={part.quantity}
            defaultValue={part.quantity}
            disabled={busy || notUsed}
            onBlur={e => {
              const q = Number(e.target.value);
              if (Number.isInteger(q) && q >= 1 && q <= 999 && q !== part.quantity) onUpdate({ quantity: q });
              else e.target.value = String(part.quantity);
            }}
            className={selectClass}
          />
          {part.is_per_stage && <span aria-hidden="true" className="hidden text-xs text-ink-muted md:block">per stage</span>}
        </label>

        <label className="col-span-2 md:col-span-1">
          <span className="field-label md:sr-only">Spare part</span>
          <select
            value={part.spare_class ?? ''}
            disabled={busy || notUsed}
            onChange={e => onUpdate({ spare_class: e.target.value || null })}
            className={selectClass}
          >
            {Object.entries(SPARE_LABELS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </label>

        <div className="col-span-2 min-w-0 md:col-span-1">
          <span className={notUsed ? 'text-ink-muted' : 'text-ink-soft'}>
            {count(part.materials.length, 'material')}{defaultMaterial ? `, default ${defaultMaterial.material_code}` : ''}
          </span>
          {part.materials_source === 'model' && <span className="block text-xs font-medium text-brand">Own list for this model</span>}
        </div>

        <div className="col-span-2 flex gap-5 md:col-span-1 md:justify-end">
          {!notUsed && (
            <>
              <button onClick={onToggle} aria-expanded={open} className={ROW_ACTION}>{open ? 'Close' : 'Edit materials'}</button>
              <button onClick={onToggleNumbers} aria-expanded={numbersOpen} className={ROW_ACTION}>{numbersOpen ? 'Close' : 'Part numbers'}</button>
            </>
          )}
        </div>
      </div>

      {numbersOpen && !notUsed && <PartNumbers part={part} busy={busy} onUpdate={onUpdateNumber} modelId={modelId} onList={onList} />}

      {open && !notUsed && (
        <MaterialEditor
          part={part}
          allMaterials={allMaterials}
          busy={busy}
          onSave={onSaveMaterials}
          onReset={onResetMaterials}
          onCancel={onToggle}
        />
      )}
    </div>
  );
}

interface FoundPart {
  part_id: string;
  part_number: string;
  pattern_number: string | null;
  revision: string;
  model_code: string;
  part_type: string;
  used_by_models: number;
}
interface WhereUsed {
  documents?: DocumentRow[];
  used_by: { part_id: string; model_id: string; model_code: string; part_type: string; owner: boolean }[];
}

function PartNumbers({
  part, busy, onUpdate, modelId, onList,
}: {
  part: ModelPart;
  busy: boolean;
  onUpdate: (partId: string, change: Record<string, unknown>) => void;
  modelId: string;
  onList: (list: PartsList) => void;
}) {
  const field = 'field py-1.5 tabular-nums';
  // Which material row has its sharing panel open
  const [sharing, setSharing] = useState<string | null>(null);
  // Which material row has its drawings open
  const [drawings, setDrawings] = useState<string | null>(null);
  // Save a field when the user leaves it, only if it changed
  const onBlur = (partId: string, key: string, current: string | null | undefined) =>
    (e: React.FocusEvent<HTMLInputElement>) => {
      const next = e.target.value.trim();
      if (next !== (current ?? '')) onUpdate(partId, { [key]: next || null });
    };

  return (
    <div className="border-t border-line bg-ground px-4 pb-5 pt-4 text-sm">
      <p className="mb-3 max-w-3xl text-ink-soft">
        One part number per material. Your own number replaces the generated one, and cast parts can have a pattern number.
        A part that several models use can be shared, so it has the same numbers, revision and price everywhere.
      </p>
      {part.materials.length === 0 && <p className="text-ink-muted">This part has no allowed materials.</p>}
      <ul className="divide-y divide-line border-y border-line">
        {part.materials.map(m => {
          const usedElsewhere = !!m.shared_from || (m.used_by_models ?? 0) > 0;
          return (
            <li key={m.material_id} className="py-3">
              <div className="grid grid-cols-2 items-end gap-x-4 gap-y-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_5rem]">
                <div className="col-span-2 min-w-0 self-center lg:col-span-1">
                  <div><span className="font-medium text-ink">{m.material_code}</span> <span className="text-ink-soft">{m.common_name}</span></div>
                  {m.part_id
                    ? <div className="break-words text-ink-soft">{m.external_number ? <span className="text-xs text-ink-muted">Generated number {m.generated_number}, not used</span> : m.generated_number}</div>
                    : <div className="text-ink-muted">No part number yet. Use "Generate part numbers" above.</div>}
                </div>
                {m.part_id && (
                  <>
                    <label>
                      <span className="field-label">Your part number</span>
                      <input key={`e-${m.external_number}`} defaultValue={m.external_number ?? ''} maxLength={100} disabled={busy}
                        onBlur={onBlur(m.part_id, 'external_number', m.external_number)} className={field} />
                    </label>
                    <label>
                      <span className="field-label">Pattern number</span>
                      <input key={`p-${m.pattern_number}`} defaultValue={m.pattern_number ?? ''} maxLength={50} disabled={busy}
                        placeholder="e.g. D-5727"
                        onBlur={onBlur(m.part_id, 'pattern_number', m.pattern_number)} className={field} />
                    </label>
                    <label>
                      <span className="field-label">Revision</span>
                      <input key={`r-${m.revision}`} defaultValue={m.revision ?? 'A'} maxLength={10} disabled={busy}
                        onBlur={e => {
                          const next = e.target.value.trim();
                          if (next && next.toUpperCase() !== m.revision) onUpdate(m.part_id!, { revision: next });
                          else e.target.value = m.revision ?? 'A';
                        }}
                        className={field} />
                    </label>
                  </>
                )}
              </div>
              {m.part_id && usedElsewhere && (
                <p className="mt-2 text-ink-soft">
                  {m.shared_from
                    ? <>Shared part of <Link to={`/catalog/models/${m.shared_from.model_id}`} className="link">{m.shared_from.model_code}</Link>.</>
                    : <>Also used by {count(m.used_by_models ?? 0, 'other model')}.</>}{' '}
                  A change here shows on every model that uses the part.
                </p>
              )}
              {m.part_id && (
                <div className="mt-1.5 flex flex-wrap items-center gap-x-5">
                  <button
                    onClick={() => { setDrawings(drawings === m.material_id ? null : m.material_id); setSharing(null); }}
                    aria-expanded={drawings === m.material_id}
                    className={ROW_ACTION}
                  >
                    {drawings === m.material_id ? 'Close drawings' : 'Drawings and CAD'}
                  </button>
                  <button
                    onClick={() => { setSharing(sharing === m.material_id ? null : m.material_id); setDrawings(null); }}
                    aria-expanded={sharing === m.material_id}
                    className={ROW_ACTION}
                  >
                    {sharing === m.material_id ? 'Close' : usedElsewhere ? 'Where used and sharing' : 'Share with another model'}
                  </button>
                </div>
              )}
              {m.part_id && drawings === m.material_id && (
                <div className="mt-3 rounded bg-white p-4">
                  <DocumentLinks
                    ownerKind="part"
                    ownerId={m.part_id}
                    sharedNote={usedElsewhere ? 'This part is used by more than one model. Its drawings are the same on all of them.' : undefined}
                  />
                </div>
              )}
              {m.part_id && sharing === m.material_id && (
                <SharePanel material={m} partName={part.display_name} modelId={modelId} onList={onList} />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// Where a part is used, and the controls to use another model's part or stop doing so
function SharePanel({
  material: m, partName, modelId, onList,
}: {
  material: PartMaterial;
  partName: string;
  modelId: string;
  onList: (list: PartsList) => void;
}) {
  const partId = m.part_id!;
  const [used, setUsed] = useState<WhereUsed | null>(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<FoundPart[] | null>(null);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    setUsed(null);
    apiGet<WhereUsed>(`/api/pumps/parts/${partId}/where-used`).then(setUsed).catch(() => setUsed({ used_by: [] }));
  }, [partId, m.shared_from?.part_id, m.used_by_models]);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) { setFound(null); return; }
    let stale = false;
    const timer = setTimeout(() => {
      apiGet<{ parts: FoundPart[] }>(`/api/pumps/parts/search?q=${encodeURIComponent(term)}&materialId=${m.material_id}&excludeModelId=${modelId}`)
        .then(r => { if (!stale) setFound(r.parts); })
        .catch(() => { if (!stale) setFound([]); });
    }, 250);
    return () => { stale = true; clearTimeout(timer); };
  }, [query, m.material_id, modelId]);

  const act = async (action: () => Promise<PartsList>) => {
    setWorking(true);
    try {
      onList(await action());
      setQuery('');
    } catch { /* the failure is shown by the save notice */ } finally {
      setWorking(false);
    }
  };
  const use = async (target: FoundPart) => {
    const yes = await confirmDialog(
      `Use part ${target.part_number} of model ${target.model_code} for ${partName} in ${m.material_code}? This model then shows that part's number, pattern number, revision and price. Its own number ${m.part_number} is no longer used.`,
      'Use this part'
    );
    if (yes) act(() => apiPut<PartsList>(`/api/pumps/parts/${partId}/share`, { part_id: target.part_id }));
  };
  const stop = async () => {
    const yes = await confirmDialog(
      `Stop sharing ${m.part_number} with model ${m.shared_from?.model_code}? This model keeps the same numbers as its own copy, and later changes are no longer shared.`,
      'Stop sharing'
    );
    if (yes) act(() => apiDelete(`/api/pumps/parts/${partId}/share`) as unknown as Promise<PartsList>);
  };

  const others = used?.used_by.filter(u => u.model_id !== modelId) ?? [];
  return (
    <div className="mt-3 space-y-4 rounded bg-white p-4 text-sm">
      <div>
        <h4 className="mb-1 font-semibold text-ink">Where used</h4>
        {!used ? <p className="text-ink-muted">Loading...</p> : others.length === 0 ? (
          <p className="text-ink-muted">Only this model uses part {m.part_number}.</p>
        ) : (
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {used.used_by.map(u => (
              <li key={u.part_id} className="text-ink-soft">
                {u.model_id === modelId
                  ? <span className="tabular-nums">{u.model_code}</span>
                  : <Link to={`/catalog/models/${u.model_id}`} className="tabular-nums underline hover:text-ink">{u.model_code}</Link>}
                <span className="text-ink-muted">{u.model_id === modelId ? ' (this model)' : ''}{u.owner ? ' (owns the part)' : ''}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {used && (used.documents?.length ?? 0) > 0 && (
        <div>
          <h4 className="mb-1 font-semibold text-ink">Drawings and documents</h4>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {used.documents!.map(d => <li key={d.id}><DocumentRef doc={d} className="tabular-nums text-ink-soft" /></li>)}
          </ul>
        </div>
      )}
      {m.shared_from ? (
        <button onClick={stop} disabled={working} className="btn">
          Stop sharing
        </button>
      ) : (
        <div>
          <label className="field-label" htmlFor={`share-${partId}`}>
            Use an existing part of another model
          </label>
          <input
            id={`share-${partId}`}
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search by part number or pattern number"
            className="field max-w-sm"
          />
          {found && found.length === 0 && (
            <p className="text-ink-muted mt-1">No part in {m.material_code} on another model matches. A shared part must be the same material.</p>
          )}
          {found && found.length > 0 && (
            <ul className="mt-3 divide-y divide-line border-y border-line">
              {found.map(f => (
                <li key={f.part_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <span className="tabular-nums text-ink">{f.part_number}</span>
                  {f.pattern_number && <span className="text-ink-muted">pattern <span className="tabular-nums">{f.pattern_number}</span></span>}
                  <span className="text-ink-muted">{f.part_type}, <span className="tabular-nums">{f.model_code}</span>, rev {f.revision}</span>
                  {f.used_by_models > 1 && <span className="text-ink-muted">used by {f.used_by_models} models</span>}
                  <button onClick={() => use(f)} disabled={working} className="btn btn-sm ml-auto">
                    Use this part
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

interface Choice { allowed: boolean; isDefault: boolean; isStandard: boolean }

function MaterialEditor({
  part, allMaterials, busy, onSave, onReset, onCancel,
}: {
  part: ModelPart;
  allMaterials: CatalogMaterial[];
  busy: boolean;
  onSave: (materials: { material_id: string; is_default: boolean; is_standard: boolean }[]) => void;
  onReset: () => void;
  onCancel: () => void;
}) {
  const [choices, setChoices] = useState<Record<string, Choice>>(() => {
    const initial: Record<string, Choice> = {};
    for (const m of part.materials) {
      initial[m.material_id] = { allowed: true, isDefault: m.is_default, isStandard: m.is_standard };
    }
    return initial;
  });
  const [showAll, setShowAll] = useState(false);

  const typeIds = useMemo(() => new Set(part.hi_type_materials.map(m => m.material_id)), [part.hi_type_materials]);

  // Materials of the pump type first; the rest of the catalog on request
  const groups = useMemo(() => {
    const visible = allMaterials.filter(m => showAll || typeIds.has(m.id) || choices[m.id]?.allowed);
    const byGroup = new Map<string, CatalogMaterial[]>();
    for (const m of visible) {
      if (!byGroup.has(m.materialGroup)) byGroup.set(m.materialGroup, []);
      byGroup.get(m.materialGroup)!.push(m);
    }
    return [...byGroup.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    // choices is left out on purpose: a material should not vanish from view when unticked
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allMaterials, showAll, typeIds]);

  const get = (id: string): Choice => choices[id] ?? { allowed: false, isDefault: false, isStandard: true };
  const set = (id: string, change: Partial<Choice>) =>
    setChoices(prev => ({ ...prev, [id]: { ...(prev[id] ?? { allowed: false, isDefault: false, isStandard: true }), ...change } }));

  const toggleAllowed = (id: string) => {
    const c = get(id);
    set(id, c.allowed ? { allowed: false, isDefault: false } : { allowed: true });
  };
  const makeDefault = (id: string) =>
    setChoices(prev => {
      const next: Record<string, Choice> = {};
      for (const [k, v] of Object.entries(prev)) next[k] = { ...v, isDefault: false };
      next[id] = { ...(next[id] ?? { allowed: true, isStandard: true, isDefault: false }), allowed: true, isDefault: true };
      return next;
    });

  const allowed = Object.entries(choices).filter(([, c]) => c.allowed);
  const hasDefault = allowed.some(([, c]) => c.isDefault);

  const save = () =>
    onSave(allowed.map(([id, c]) => ({ material_id: id, is_default: c.isDefault, is_standard: c.isStandard })));

  return (
    <div className="border-t border-line bg-ground px-4 pb-5 pt-4 text-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <p className="max-w-2xl text-ink-soft">
          Tick the materials this model offers for {part.display_name.toLowerCase()}. Certification and lubrication
          rules still apply on top when a pump is configured.
        </p>
        <Check label="Show every material in the catalog" checked={showAll} onChange={setShowAll} />
      </div>

      {groups.length === 0 && <p className="mb-3 text-ink-soft">No materials are defined for this part type yet. Tick "Show every material" to pick from the catalog.</p>}

      <div className="mb-5 grid gap-x-10 gap-y-5 lg:grid-cols-2">
        {groups.map(([group, materials]) => (
          <fieldset key={group} className="min-w-0">
            <legend className="mb-1 font-semibold text-ink">{humanize(group)}</legend>
            <ul className="divide-y divide-line border-y border-line">
              {materials.map(m => {
                const c = get(m.id);
                return (
                  <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                    <label className="flex min-w-[14rem] flex-1 items-center gap-2 text-ink">
                      <input type="checkbox" checked={c.allowed} onChange={() => toggleAllowed(m.id)} />
                      <span>{m.materialCode} <span className="text-ink-soft">{m.commonName}</span></span>
                      {!typeIds.has(m.id) && <span className="text-xs text-warn whitespace-nowrap">not in pump type list</span>}
                    </label>
                    {c.allowed && (
                      <>
                        <label className="flex items-center gap-1.5 text-ink-soft">
                          <input type="radio" name={`default-${part.id}`} checked={c.isDefault} onChange={() => makeDefault(m.id)} />
                          Default
                        </label>
                        <label className="flex items-center gap-1.5 text-ink-soft" title="Non-standard materials are flagged for engineering review">
                          <input type="checkbox" checked={c.isStandard} onChange={e => set(m.id, { isStandard: e.target.checked })} />
                          Standard
                        </label>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </fieldset>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button onClick={save} disabled={busy} className="btn btn-primary">
          Save list for this model
        </button>
        <button onClick={onCancel} disabled={busy} className="btn">
          Cancel
        </button>
        {part.materials_source === 'model' && (
          <button onClick={onReset} disabled={busy} className="btn">
            Reset to pump type list
          </button>
        )}
        <span className="text-ink-soft sm:ml-auto">
          {allowed.length} allowed{allowed.length === 0 ? '. This part will offer no materials.' : hasDefault ? '' : ', no default chosen'}
        </span>
      </div>
    </div>
  );
}
