import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useProjectStore } from '../stores/projectStore';
import { useSelectionStore } from '../stores/selectionStore';
import { useConfigurationStore } from '../stores/configurationStore';
import type { CSSProperties, ReactNode } from 'react';
import { ImpellerSpinner, SearchingPumps } from '../components/Impeller';
import { useReorder } from '../lib/motion';
import { peiText, LIQUID_KINDS, LIQUID_KIND_LABELS, glycolProperties, isGlycol, candidateFit, candidateNpshMargin, hasThinNpshMargin, rankCandidates, type LiquidKind, type PumpCandidate, type DutyPoint, type SiteConstraints } from '@magnum-opus/shared';
import { usePumpTypes } from '../lib/pumpTypes';
import { doeBadge } from '../components/DoeSection';
import { CurveThumb } from '../components/CurveThumb';
import { useUnits } from '../lib/units';
import type { Quantity, UnitFormat } from '../lib/units';
import { CHART } from '../lib/palette';
import { CompareChart, COMPARE_COLORS } from '../components/CompareChart';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { useSalesView } from '../stores/viewModeStore';

const MAX_COMPARE = 3;

const TYPE_GROUPS: { name: string; codes: string[] }[] = [
  { name: 'Overhung', codes: ['OH1', 'OH2', 'OH3', 'OH4', 'OH5', 'OH6'] },
  { name: 'Between bearings', codes: ['BB1', 'BB2', 'BB3', 'BB4', 'BB5'] },
  { name: 'Vertically suspended', codes: ['VS1', 'VS2', 'VS3', 'VS4', 'VS5', 'VS6', 'VS7'] },
];
/** Synchronous motor speeds offered for a fixed speed search, 2 to 24 poles. */
const SPEEDS_60HZ = [3600, 1800, 1200, 900, 720, 600, 514, 450, 400, 360, 300];
const SPEEDS_50HZ = [3000, 1500, 1000, 750, 600, 500, 428, 375, 333, 300];

/** The pump types and speed of a search, in a few words. */
function searchLimits(c: Partial<SiteConstraints> | null): string {
  const types = c?.hi_type_codes?.length ? c.hi_type_codes.join(', ') : 'any type';
  const speed = c?.vfd
    ? `VFD ${c.speed_min_rpm}\u2013${c.speed_max_rpm} rpm`
    : c?.driver_speed_rpm ? `${c.driver_speed_rpm} rpm` : 'any speed';
  return `${types}, ${speed}`;
}

/** Each project keeps its own duty point and results; switch to them before the form reads them. */
export function SelectionPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const current = useSelectionStore(s => s.projectId);
  const openProject = useSelectionStore(s => s.openProject);
  useLayoutEffect(() => { if (projectId) openProject(projectId); }, [projectId, openProject]);
  if (!projectId || current !== projectId) return null;
  return <SelectionForm key={projectId} />;
}

function SelectionForm() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const { activeProject: loadedProject, fetchProject } = useProjectStore();
  // The store may still hold the job opened before; its certifications must not filter this search
  const activeProject = loadedProject?.id === projectId ? loadedProject : null;
  useDocumentTitle(activeProject ? `Select pumps · ${activeProject.name}` : 'Select pumps');
  const { dutyPoint, constraints, candidates, isSearching, searchedDuty, searchedConstraints, error, setDutyPoint, setConstraints, searchPumps } = useSelectionStore();
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof DutyPoint, string>>>({});
  const { createConfiguration } = useConfigurationStore();
  const u = useUnits();
  // What the person typed, in display units, so converting to metric and back does not fight their typing.
  const [typed, setTyped] = useState<Partial<Record<keyof DutyPoint, string>>>({});
  useEffect(() => { setTyped({}); }, [u.system]);
  // Pumps ticked for side-by-side comparison (by size id), cleared by a new search.
  const [compare, setCompare] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<SortKey>('match');
  const [typeFilter, setTypeFilter] = useState('');
  // Phones: after a search the form folds into a one-line summary so the results come first.
  const [formOpen, setFormOpen] = useState(true);
  const [liquidOpen, setLiquidOpen] = useState(false);
  // Simple view: the 18 type buttons stay folded until asked for
  const sales = useSalesView();
  const [typesOpen, setTypesOpen] = useState(() => (useSelectionStore.getState().constraints.hi_type_codes ?? []).length > 0);
  const [speedError, setSpeedError] = useState('');
  // A typed fixed speed, for one that is not in the list (kept when coming back to the page).
  const [speedOther, setSpeedOther] = useState(() => {
    const n = useSelectionStore.getState().constraints.driver_speed_rpm;
    return !!n && ![...SPEEDS_60HZ, ...SPEEDS_50HZ].includes(n);
  });
  const chosenTypes: string[] = constraints.hi_type_codes ?? [];
  const showTypes = !sales || typesOpen;
  // Custom pump types (Catalog, Pump types) that have families get a group of their own
  const pumpTypes = usePumpTypes();
  const customCodes = (pumpTypes?.custom ?? []).filter(t => t.families > 0).map(t => t.code);
  const typeGroups = customCodes.length > 0 ? [...TYPE_GROUPS, { name: 'Custom', codes: customCodes }] : TYPE_GROUPS;
  const rpmField = (id: string, label: string, key: 'speed_min_rpm' | 'speed_max_rpm' | 'driver_speed_rpm') => (
    <div className="relative">
      <input
        id={id}
        type="number"
        step="any"
        inputMode="numeric"
        aria-label={label}
        aria-invalid={!!speedError}
        value={constraints[key] ?? ''}
        onFocus={e => e.target.select()}
        onChange={e => {
          const v = parseFloat(e.target.value);
          setConstraints({ [key]: isNaN(v) ? undefined : v });
          setSpeedError('');
        }}
        className={`field pr-12 tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none ${
          speedError ? 'border-bad' : ''
        }`}
      />
      <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-muted">rpm</span>
    </div>
  );
  useEffect(() => { setCompare([]); }, [candidates]);
  const toggleCompare = (id: string) => setCompare(prev =>
    prev.includes(id) ? prev.filter(x => x !== id) : prev.length >= MAX_COMPARE ? prev : [...prev, id]);
  const compared = compare.map(id => candidates.find(c => c.pump_size_id === id)).filter((c): c is PumpCandidate => !!c);

  useEffect(() => {
    if (projectId && !activeProject) fetchProject(projectId);
  }, [projectId, activeProject, fetchProject]);

  const handleSearch = async () => {
    const errors: Partial<Record<keyof DutyPoint, string>> = {};
    const num = (k: keyof DutyPoint) => dutyPoint[k] as number | undefined;
    if (!(Number(num('flow_m3h')) > 0)) errors.flow_m3h = 'Enter a flow greater than 0';
    if (!(Number(num('head_m')) > 0)) errors.head_m = 'Enter a head greater than 0';
    if (num('npsha_m') === undefined || Number(num('npsha_m')) < 0) errors.npsha_m = 'Enter NPSH available (0 or more)';
    if (num('fluid_sg') !== undefined && !(Number(num('fluid_sg')) > 0)) errors.fluid_sg = 'Must be greater than 0';
    let speedProblem = '';
    if (constraints.vfd) {
      const lo = Number(constraints.speed_min_rpm), hi = Number(constraints.speed_max_rpm);
      if (!(lo > 0) || !(hi > 0)) speedProblem = 'Enter the lowest and highest speed';
      else if (lo > hi) speedProblem = 'The lowest speed must not be above the highest';
    }
    setSpeedError(speedProblem);
    setFieldErrors(errors);
    if (errors.fluid_sg) setLiquidOpen(true);
    if (Object.keys(errors).length > 0 || speedProblem) { setFormOpen(true); return; }
    // Search with this job's certifications, loading the job first if it has not arrived yet
    let project = activeProject;
    if (!project && projectId) {
      await fetchProject(projectId);
      const loaded = useProjectStore.getState().activeProject;
      project = loaded?.id === projectId ? loaded : null;
    }
    if (!project) { useSelectionStore.setState({ error: 'The project could not be loaded, so its certifications are unknown. Reload and try again.' }); return; }
    await searchPumps(project.certifications, project.api610MaterialClass);
    // On a phone the results take the place of the form; it stays open when there is nothing to show.
    const after = useSelectionStore.getState();
    setFormOpen(!!after.error || after.candidates.length === 0);
  };

  // A second tap while the first pump is being created must not create another one
  const creating = useRef(false);
  const handleSelect = async (candidate: PumpCandidate) => {
    // Configure for the duty that produced these results, not whatever is in the form now.
    if (!projectId || !searchedDuty || creating.current) return;
    creating.current = true;
    let configId: string;
    try {
      configId = await createConfiguration({
        project_id: projectId,
        pump_size_id: candidate.pump_size_id,
        tag_number: '',
        service: '',
        duty_flow_m3h: Number(searchedDuty.flow_m3h),
        duty_head_m: Number(searchedDuty.head_m),
        npsha_m: Number(searchedDuty.npsha_m),
        fluid_sg: Number(searchedDuty.fluid_sg ?? 1.0),
        fluid_temp_c: Number(searchedDuty.fluid_temperature_c ?? 20),
        ...(Number(searchedDuty.fluid_viscosity_cst) > 0 ? { fluid_viscosity_cst: Number(searchedDuty.fluid_viscosity_cst) } : {}),
        ...((LIQUID_KINDS as readonly string[]).includes(searchedDuty.fluid_type ?? '') ? {
          liquid_kind: searchedDuty.fluid_type,
          ...(searchedDuty.fluid_type !== 'other' ? { fluid_name: LIQUID_KIND_LABELS[searchedDuty.fluid_type as LiquidKind] } : {}),
          ...(isGlycol(searchedDuty.fluid_type) && searchedDuty.glycol_pct != null ? { glycol_pct: searchedDuty.glycol_pct } : {}),
        } : {}),
        impeller_trim_mm: candidate.at_duty?.trim_mm ?? candidate.impeller_diameter_mm,
        speed_rpm: candidate.speed_rpm,
      });
    } catch {
      // The app-wide notice says why the pump was not created
      creating.current = false;
      return;
    }
    navigate(`/projects/${projectId}/configure/${configId}`);
  };

  const numField = (label: string, key: keyof DutyPoint, unitOrQuantity: string | { q: Quantity }, big = false) => {
    const q = typeof unitOrQuantity === 'string' ? null : unitOrQuantity.q;
    const unit = q ? u.label(q) : (unitOrQuantity as string);
    const metric = dutyPoint[key] as number | undefined;
    const shown = typed[key] ?? (metric === undefined ? '' : q ? String(Number(u.to(metric, q).toPrecision(4))) : String(metric));
    return (
    <div>
      <label htmlFor={`duty-${key}`} className="field-label">{label}</label>
      <div className="relative">
        <input
          id={`duty-${key}`}
          type="number"
          step="any"
          inputMode="decimal"
          aria-label={unit ? `${label} (${unit})` : label}
          value={shown}
          onFocus={e => e.target.select()}
          onChange={e => {
            setTyped({ ...typed, [key]: e.target.value });
            const v = e.target.value === '' ? undefined : parseFloat(e.target.value);
            setDutyPoint({ [key]: v === undefined || isNaN(v) ? undefined : q ? u.from(v, q) : v });
            if (fieldErrors[key]) setFieldErrors({ ...fieldErrors, [key]: undefined });
          }}
          aria-invalid={!!fieldErrors[key]}
          className={`field ${unit ? 'pr-14' : ''} tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none ${
            big ? 'py-2.5 !text-lg font-semibold' : ''
          } ${fieldErrors[key] ? 'border-bad' : ''}`}
        />
        {unit && (
          <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-muted">{unit}</span>
        )}
      </div>
      {fieldErrors[key] && <p className="mt-1 text-xs text-bad">{fieldErrors[key]}</p>}
    </div>
    );
  };

  const collapsed = !formOpen && !!searchedDuty;
  const sameValues = (a: object, b: object | null) =>
    JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b ?? {}).sort());
  // The certifications of the job may have changed since the search answered them
  const wantedCerts: string[] = activeProject?.certifications ?? [];
  const checkedCerts: string[] = candidates[0]?.certification_fit?.checks.map(k => k.code) ?? [];
  const certsChanged = !!activeProject && candidates.length > 0 && (wantedCerts.some(c => !checkedCerts.includes(c))
    || checkedCerts.some(c => !wantedCerts.includes(c) && !(c === 'NSF372' && wantedCerts.includes('NSF61'))));
  const stale = !!searchedDuty && (certsChanged || !(sameValues(dutyPoint, searchedDuty) && sameValues(constraints, searchedConstraints)));
  const liquidSummary = [
    (LIQUID_KIND_LABELS[dutyPoint.fluid_type as LiquidKind] ?? dutyPoint.fluid_type ?? 'Water')
      + (isGlycol(dutyPoint.fluid_type) && dutyPoint.glycol_pct != null ? ` ${dutyPoint.glycol_pct} %` : ''),
    dutyPoint.fluid_sg !== undefined ? `SG ${dutyPoint.fluid_sg}` : null,
    dutyPoint.fluid_viscosity_cst !== undefined ? `${dutyPoint.fluid_viscosity_cst} cSt` : null,
    dutyPoint.fluid_temperature_c !== undefined ? u.fmt(dutyPoint.fluid_temperature_c, 'temp') : null,
  ].filter(Boolean).join(', ');

  // Built-in liquids: a glycol mixture fills SG and viscosity from its strength and temperature
  const glycolDuty = isGlycol(dutyPoint.fluid_type);
  const glycolNotes = glycolDuty && dutyPoint.glycol_pct != null
    ? glycolProperties(dutyPoint.fluid_type as 'ethylene_glycol', dutyPoint.glycol_pct, dutyPoint.fluid_temperature_c ?? 20).notes : [];
  function setGlycol(pct: number | undefined, kind: string | undefined) {
    const k = kind ?? dutyPoint.fluid_type;
    if (!isGlycol(k) || pct === undefined || !Number.isFinite(pct)) { setDutyPoint({ glycol_pct: pct }); return; }
    const p = glycolProperties(k, pct, dutyPoint.fluid_temperature_c ?? 20);
    setDutyPoint({ glycol_pct: pct, fluid_sg: p.sg, fluid_viscosity_cst: p.viscosityCst });
  }
  function pickLiquid(k: string) {
    if (isGlycol(k)) { setDutyPoint({ fluid_type: k }); setGlycol(dutyPoint.glycol_pct ?? 30, k); return; }
    setDutyPoint({ fluid_type: k, glycol_pct: undefined, ...(k === 'water' ? { fluid_sg: 1, fluid_viscosity_cst: 1 } : {}) });
    setTyped({});
  }
  // A temperature change re-reads the mixture's properties
  useEffect(() => {
    if (glycolDuty && dutyPoint.glycol_pct != null) setGlycol(dutyPoint.glycol_pct, undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dutyPoint.fluid_temperature_c]);
  const viscousResults = candidates.filter(c => c.at_duty?.viscous);
  const outsideMethod = viscousResults.some(c => c.at_duty?.viscous?.status === 'outside');

  const npsha = Number(searchedDuty?.npsha_m ?? 0);
  // Match rank: pumps that work first, then those with an issue, then those short of
  // NPSH. Sorting and filtering below only change what is shown, never this rank.
  const ranked = rankCandidates(candidates, npsha);
  const rankOf = new Map<string, number>(ranked.map((c, i) => [c.pump_size_id, i + 1]));
  const types: string[] = [...new Set(candidates.map(c => c.hi_type_code as string))].sort();
  const activeType = types.includes(typeFilter) ? typeFilter : '';
  const sortValue = (c: PumpCandidate): number => {
    const d = c.at_duty;
    if (sortBy === 'efficiency') return -(d ? d.efficiency_pct : c.rated_efficiency_pct);
    if (sortBy === 'power') return d ? d.power_kw : c.rated_power_kw;
    if (sortBy === 'npsh') return -(candidateNpshMargin(c, npsha) ?? -Infinity);
    return rankOf.get(c.pump_size_id) ?? 0;
  };
  const view = (list: PumpCandidate[]) => list
    .filter(c => !activeType || c.hi_type_code === activeType)
    .sort((a, b) => sortValue(a) - sortValue(b));
  const good = view(ranked.filter(c => candidateFit(c, npsha) === 'good'));
  const marginal = view(ranked.filter(c => candidateFit(c, npsha) === 'marginal'));
  const npshShort = view(ranked.filter(c => candidateFit(c, npsha) === 'npsh_short'));

  const group = {
    rankOf, npsha, dutyFlow: Number(searchedDuty?.flow_m3h), dutyHead: Number(searchedDuty?.head_m),
    onSelect: handleSelect, compare, onToggleCompare: toggleCompare,
  };

  return (
    <div>
      <Breadcrumbs items={[
        { label: 'Projects', to: '/' },
        { label: activeProject?.name || 'Project', to: `/projects/${projectId}` },
        { label: 'Select pump' },
      ]} />
      <h1 className="mb-4 text-2xl font-bold text-ink">Select a pump</h1>

      <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)] gap-5 lg:gap-8 items-start">
        {/* Duty point form */}
        <div className="lg:sticky lg:top-4">
          {collapsed && searchedDuty && (
            <div className="lg:hidden flex items-center justify-between gap-3 card px-4 py-3">
              <div className="min-w-0">
                <div className="text-base font-semibold tabular-nums text-ink">
                  {u.fmt(Number(searchedDuty.flow_m3h), 'flow')} at {u.fmt(Number(searchedDuty.head_m), 'head')}
                </div>
                <div className="text-xs text-ink-muted mt-0.5">
                  NPSH available {u.fmt(Number(searchedDuty.npsha_m), 'head')}, {searchLimits(searchedConstraints)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(true)}
                className="btn shrink-0"
              >
                Change
              </button>
            </div>
          )}
          <form data-no-guard
            noValidate
            onSubmit={e => { e.preventDefault(); handleSearch(); }}
            className={`card divide-y divide-line ${collapsed ? 'max-lg:hidden' : ''}`}
          >
            <div className="p-4 sm:p-5">
              <h2 className="mb-3 text-lg font-semibold text-ink">Duty point</h2>
              <div className="grid grid-cols-2 gap-3">
                {numField('Flow', 'flow_m3h', { q: 'flow' }, true)}
                {numField('Head', 'head_m', { q: 'head' }, true)}
              </div>
              <div className="mt-3">
                {numField('NPSH available', 'npsha_m', { q: 'head' })}
              </div>
            </div>
            <div className="p-4 sm:px-5">
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <span id="duty-types-label" className="text-sm font-medium text-ink">Pump type</span>
                  <span className="text-sm text-ink-soft">
                    {chosenTypes.length === 0 ? 'Any type' : chosenTypes.length <= 3 ? chosenTypes.join(', ') : `${chosenTypes.length} chosen`}
                    {sales && (
                      <button type="button" aria-expanded={showTypes} aria-controls="duty-types" onClick={() => setTypesOpen(!showTypes)} className="link ml-2.5 max-sm:py-2">
                        {showTypes ? 'Hide' : 'Choose'}
                      </button>
                    )}
                    {chosenTypes.length > 0 && (
                      <button type="button" onClick={() => setConstraints({ hi_type_codes: [] })} className="ml-2.5 text-ink-soft underline underline-offset-2 hover:text-ink max-sm:py-2">
                        Clear
                      </button>
                    )}
                  </span>
                </div>
                {showTypes && <div id="duty-types" role="group" aria-labelledby="duty-types-label" className="mt-2 space-y-3">
                  {typeGroups.map(g => {
                    const allOn = g.codes.every(c => chosenTypes.includes(c));
                    return (
                      <div key={g.name}>
                        <button
                          type="button"
                          aria-pressed={allOn}
                          onClick={() => setConstraints({
                            hi_type_codes: allOn ? chosenTypes.filter(c => !g.codes.includes(c)) : [...new Set([...chosenTypes, ...g.codes])],
                          })}
                          className={`mb-1 text-xs hover:text-ink hover:underline ${allOn ? 'font-semibold text-brand' : 'text-ink-muted'}`}
                          title={allOn ? `Remove every ${g.name.toLowerCase()} type` : `Choose every ${g.name.toLowerCase()} type`}
                        >
                          {g.name}
                        </button>
                        <div className={g.name === 'Custom' ? 'flex flex-wrap gap-1' : 'grid grid-cols-7 gap-1'}>
                          {g.codes.map(code => {
                            const on = chosenTypes.includes(code);
                            return (
                              <button
                                key={code}
                                type="button"
                                aria-pressed={on}
                                onClick={() => setConstraints({ hi_type_codes: on ? chosenTypes.filter(c => c !== code) : [...chosenTypes, code] })}
                                className={`py-1.5 max-sm:py-2.5 ${g.name === 'Custom' ? 'px-2' : ''} rounded border tabular-nums text-xs font-medium ${
                                  on ? 'border-brand bg-brand text-white' : 'border-line bg-white text-ink-soft hover:border-ink-muted'
                                }`}
                              >
                                {code}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>}
              </div>
              <div className="mt-5">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label htmlFor={constraints.vfd ? 'duty-speed-min' : 'duty-speed'} className="text-sm font-medium text-ink">Speed</label>
                  <label className="flex items-center gap-2 text-xs text-ink-soft max-sm:py-1.5">
                    <input
                      type="checkbox"
                      checked={constraints.vfd || false}
                      onChange={e => {
                        const top = constraints.speed_max_rpm ?? constraints.driver_speed_rpm ?? 1800;
                        setConstraints(e.target.checked
                          ? { vfd: true, speed_max_rpm: top, speed_min_rpm: constraints.speed_min_rpm ?? Math.round(top / 2) }
                          : { vfd: false });
                        setSpeedError('');
                      }}
                      className="h-4 w-4"
                    />
                    Variable speed drive (VFD)
                  </label>
                </div>
                {constraints.vfd ? (
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                    {rpmField('duty-speed-min', 'Lowest speed (rpm)', 'speed_min_rpm')}
                    <span className="text-xs text-ink-muted">to</span>
                    {rpmField('duty-speed-max', 'Highest speed (rpm)', 'speed_max_rpm')}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      id="duty-speed"
                      value={speedOther ? 'other' : constraints.driver_speed_rpm ?? ''}
                      onChange={e => {
                        setSpeedOther(e.target.value === 'other');
                        if (e.target.value !== 'other') setConstraints({ driver_speed_rpm: e.target.value ? Number(e.target.value) : undefined });
                      }}
                      className={`${speedOther ? '' : 'col-span-2'} field`}
                    >
                      <option value="">Any speed</option>
                      <optgroup label="60 Hz">
                        {SPEEDS_60HZ.map(n => <option key={n} value={n}>{n} rpm</option>)}
                      </optgroup>
                      <optgroup label="50 Hz">
                        {SPEEDS_50HZ.filter(n => !SPEEDS_60HZ.includes(n)).map(n => <option key={n} value={n}>{n} rpm</option>)}
                      </optgroup>
                      <option value="other">Other speed</option>
                    </select>
                    {speedOther && rpmField('duty-speed-other', 'Speed (rpm)', 'driver_speed_rpm')}
                  </div>
                )}
                {speedError && <p className="mt-1 text-xs text-bad">{speedError}</p>}
                {(constraints.vfd || !!constraints.driver_speed_rpm) && (
                  <p className="mt-1.5 text-xs text-ink-muted">
                    {constraints.vfd
                      ? 'Each pump is run at the speed in this range that meets the duty, never above its catalog speed.'
                      : `Lists pumps rated ${Math.round(constraints.driver_speed_rpm! * 0.95)} to ${constraints.driver_speed_rpm} rpm, which allows for motor slip.`}
                  </p>
                )}
              </div>
            </div>

            <div>
              <button
                type="button"
                aria-expanded={liquidOpen}
                aria-controls="duty-liquid"
                onClick={() => setLiquidOpen(!liquidOpen)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-tone/60 focus-visible:-outline-offset-2 sm:px-5"
              >
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-3">
                  <span className="text-sm font-medium text-ink">Liquid</span>
                  {!liquidOpen && <span className="min-w-0 text-sm text-ink-soft">{liquidSummary}</span>}
                </span>
                <svg aria-hidden="true" viewBox="0 0 12 8" className={`h-2 w-3 shrink-0 text-ink-muted transition-transform ${liquidOpen ? 'rotate-180' : ''}`}>
                  <path d="M1.5 1.5 6 6l4.5-4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <div id="duty-liquid" hidden={!liquidOpen} className="px-4 pb-4 sm:px-5">
                <div className="grid grid-cols-3 gap-3">
                  <div className={glycolDuty ? 'col-span-2' : 'col-span-3'}>
                    <label htmlFor="duty-fluid" className="field-label">Liquid</label>
                    <select
                      id="duty-fluid"
                      value={(LIQUID_KINDS as readonly string[]).includes(dutyPoint.fluid_type ?? 'water') ? (dutyPoint.fluid_type ?? 'water') : 'other'}
                      onChange={e => pickLiquid(e.target.value)}
                      className="field"
                    >
                      {LIQUID_KINDS.map(k => <option key={k} value={k}>{LIQUID_KIND_LABELS[k]}</option>)}
                    </select>
                  </div>
                  {glycolDuty && (
                    <div>
                      <label htmlFor="duty-glycol" className="field-label">Glycol, % by mass</label>
                      <input
                        id="duty-glycol" type="number" step="any" inputMode="decimal" min={0} max={60}
                        value={dutyPoint.glycol_pct ?? ''}
                        onChange={e => setGlycol(e.target.value === '' ? undefined : Number(e.target.value), undefined)}
                        className="field tabular-nums"
                      />
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-3 mt-3">
                  {glycolDuty ? (
                    <>
                      {numField('Temperature', 'fluid_temperature_c', { q: 'temp' })}
                      <ReadOnlyValue label="Specific gravity" value={dutyPoint.fluid_sg !== undefined ? String(dutyPoint.fluid_sg) : '--'} />
                      <ReadOnlyValue label="Viscosity" value={dutyPoint.fluid_viscosity_cst !== undefined ? u.fmt(dutyPoint.fluid_viscosity_cst, 'viscosity') : '--'} />
                    </>
                  ) : (
                    <>
                      {numField('Specific gravity', 'fluid_sg', '')}
                      {numField('Viscosity', 'fluid_viscosity_cst', 'cSt')}
                      {numField('Temperature', 'fluid_temperature_c', { q: 'temp' })}
                    </>
                  )}
                </div>
                {glycolNotes.length > 0 && <p className="mt-2 text-xs text-warn" role="alert">{glycolNotes.join(' ')}</p>}
                <p className="mt-3 text-xs text-ink-muted">
                  {glycolDuty ? 'Specific gravity and viscosity are typical values for the mixture at the temperature. ' : ''}
                  A viscous liquid is corrected by ANSI/HI 9.6.7: pumps are trimmed and ranked on the corrected curves, and power includes the specific gravity.
                </p>
              </div>
            </div>

            <div className="p-4 sm:p-5">
              <button type="submit" disabled={isSearching} className="btn btn-primary w-full py-3 text-base">
                {isSearching ? <span className="inline-flex items-center gap-2"><ImpellerSpinner /> Searching...</span> : 'Search pumps'}
              </button>
              {error && <p role="alert" className="mt-3 text-sm text-bad">{error}</p>}
              {(activeProject?.certifications?.length ?? 0) > 0 && (
                <p className="mt-3 text-xs text-ink-muted">
                  Each result says whether it can meet the project's certifications:{' '}
                  <Link to={`/projects/${projectId}`} className="link">{activeProject!.certifications.join(', ')}</Link>
                </p>
              )}
            </div>
          </form>
        </div>

        {/* Candidate Results */}
        <div className="min-w-0 space-y-5">
          {isSearching && <SearchingPumps duty={`${u.fmt(Number(dutyPoint.flow_m3h), 'flow')} at ${u.fmt(Number(dutyPoint.head_m), 'head')}`} />}

          {!isSearching && searchedDuty && stale && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-warn-line bg-warn-soft px-4 py-2.5 text-sm text-warn">
              <span>The inputs have changed since this search.</span>
              <button type="button" onClick={handleSearch} className="btn btn-sm">Search again</button>
            </div>
          )}

          {!isSearching && searchedDuty && candidates.length > 0 && (
            <>
              <div data-tour="results" className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
                <div className="min-w-0 basis-80 grow">
                  <h2 className="text-lg font-semibold tabular-nums text-ink">
                    {candidates.length} {candidates.length === 1 ? 'pump' : 'pumps'} for {u.fmt(Number(searchedDuty.flow_m3h), 'flow')} at {u.fmt(Number(searchedDuty.head_m), 'head')}
                  </h2>
                  <p className="mt-0.5 text-sm text-ink-muted">
                    Values are at the duty flow, impeller trimmed for the duty head{searchedConstraints?.vfd ? ', at the speed the drive would run each pump' : ''}.
                  </p>
                </div>
                {candidates.length > 1 && (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    {types.length > 1 && (
                      <select aria-label="Filter by pump type" value={activeType} onChange={e => setTypeFilter(e.target.value)} className="field w-auto py-1.5">
                        <option value="">All types</option>
                        {types.map(t => <option key={t} value={t}>{t}</option>)}
                      </select>
                    )}
                    <label className="flex items-center gap-2 whitespace-nowrap text-ink-soft">
                      Sort by
                      <select value={sortBy} onChange={e => setSortBy(e.target.value as SortKey)} className="field w-auto py-1.5">
                        <option value="match">Best match</option>
                        <option value="efficiency">Highest efficiency</option>
                        <option value="power">Lowest power</option>
                        <option value="npsh">Largest NPSH margin</option>
                      </select>
                    </label>
                  </div>
                )}
              </div>
              {viscousResults.length > 0 && (
                <div className={`text-sm ${outsideMethod ? 'rounded border border-warn-line bg-warn-soft px-4 py-2.5 text-warn' : 'text-ink-soft'}`} data-testid="viscous-note">
                  Corrected for viscosity ({u.fmt(Number(searchedDuty?.fluid_viscosity_cst), 'viscosity')}) by ANSI/HI 9.6.7: head, efficiency and power are on the liquid, and power includes SG {Number(searchedDuty?.fluid_sg ?? 1)}.
                  {outsideMethod && ' Some pumps are outside the method\u2019s range (B over 40 or over 3000 cSt): confirm their values with a test on the liquid.'}
                </div>
              )}
              {sortBy !== 'match' && <p className="text-sm text-ink-muted">The number beside each pump is still its rank as a match.</p>}
              {compared.length > 0 && (
                <ComparePanel
                  candidates={compared}
                  npsha={npsha}
                  dutyFlow={Number(searchedDuty.flow_m3h)}
                  dutyHead={Number(searchedDuty.head_m)}
                  onSelect={handleSelect}
                  onRemove={toggleCompare}
                  onClear={() => setCompare([])}
                />
              )}
              {good.length > 0 && <ResultGroup title="Recommended" candidates={good} {...group} />}
              {marginal.length > 0 && (
                <ResultGroup title="Marginal fits" note="These give the flow and head but have an issue, shown under each pump." candidates={marginal} first={good.length > 0 ? 3 : 5} {...group} />
              )}
              {npshShort.length > 0 && (
                <ResultGroup
                  title="Not enough NPSH"
                  note={`These need more than the ${u.fmt(npsha, 'head')} of NPSH available, so they would cavitate at the duty point.`}
                  candidates={npshShort}
                  first={good.length + marginal.length > 0 ? 0 : 5}
                  {...group}
                />
              )}
            </>
          )}

          {!isSearching && searchedDuty && candidates.length === 0 && !error && (
            <div className="card max-w-3xl p-5 text-sm sm:p-6">
              <p className="text-lg font-semibold text-ink">
                No pumps match {u.fmt(Number(searchedDuty.flow_m3h), 'flow')} at {u.fmt(Number(searchedDuty.head_m), 'head')}.
              </p>
              <p className="mt-2 text-ink-soft">
                A pump is listed when the duty flow is inside its flow range and it can be trimmed to give the duty head at that
                flow{searchedConstraints?.vfd ? ' at the speed it would run at' : ''}. This search was limited to{' '}
                {searchLimits(searchedConstraints)}. Try more pump types or another speed, or check the flow and head units.
              </p>
            </div>
          )}

          {!isSearching && !searchedDuty && !error && (
            <div className="max-w-2xl lg:pt-2">
              <DutySketch
                flow={dutyPoint.flow_m3h != null ? u.fmt(Number(dutyPoint.flow_m3h), 'flow') : 'flow'}
                head={dutyPoint.head_m != null ? u.fmt(Number(dutyPoint.head_m), 'head') : 'head'}
              />
              <h2 className="text-lg font-semibold text-ink">Enter the duty point and search</h2>
              <p className="mt-1.5 text-sm text-ink-soft">
                Every pump that can reach the flow and head is listed, best match first, with its efficiency, power,
                NPSH margin and trimmed impeller at your duty point.
              </p>
              <p className="mt-2 text-sm text-ink-soft">Tick up to three pumps to compare their curves side by side, then select one to configure it.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ReadOnlyValue({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="field-label">{label}</span>
      <span className="block py-2 text-sm tabular-nums text-ink" title="Looked up for the mixture">{value}</span>
    </div>
  );
}

/** The running speed, and the catalog speed when a drive slows the pump down. */
function speedText(c: PumpCandidate): string {
  return c.rated_speed_rpm && c.rated_speed_rpm !== c.speed_rpm ? `${c.speed_rpm} of ${c.rated_speed_rpm} rpm` : `${c.speed_rpm} rpm`;
}

/** Reasons a candidate is not a clean fit at the duty point. Empty means recommended. */
function fitIssues(c: PumpCandidate, npsha: number, u?: UnitFormat): string[] {
  const head = (v: number) => (u ? u.fmt(v, 'head') : `${v.toFixed(1)} m`);
  const issues: string[] = [];
  const pct = c.at_duty?.pct_of_bep ?? c.pct_of_bep;
  const region = c.at_duty?.operating_region ?? c.operating_region;
  if (region === 'outside') issues.push(`Duty flow is ${pct.toFixed(0)}% of BEP, outside the allowable 70\u2013120%`);
  if (c.at_duty && !c.at_duty.meets_head) issues.push(`Reaches only ${head(c.at_duty.head_m)} at full impeller diameter`);
  for (const k of c.certification_fit?.checks ?? []) {
    if (k.status === 'cannot') issues.push(`Cannot meet ${k.code}: ${k.reason}`);
  }
  const margin = candidateNpshMargin(c, npsha);
  if (margin === null) issues.push('NPSH required is not on file, so cavitation cannot be checked');
  else if (margin < 0) issues.push(`NPSH required exceeds NPSH available by ${head(Math.abs(margin))}`);
  else if (hasThinNpshMargin(c, npsha)) issues.push(`NPSH margin is only ${head(margin)}, less than 10% over what the pump needs`);
  return issues;
}

interface Row {
  head: string; eff: string; power: string; npshr: string; margin: number; trim: string; pct: string;
  region: string; rated: boolean;
}

type SortKey = 'match' | 'efficiency' | 'power' | 'npsh';

/** Values to display: at-duty when the size has curves, catalog rated values otherwise. */
function rowValues(c: PumpCandidate, npsha: number, u: UnitFormat): Row {
  const d = c.at_duty;
  if (d) {
    return {
      head: u.num(d.head_m, 'head'), eff: d.efficiency_pct.toFixed(1), power: u.num(d.power_kw, 'power'),
      npshr: u.num(d.npshr_m, 'head'), margin: d.npsh_margin_m, trim: u.num(d.trim_mm, 'length'), pct: d.pct_of_bep.toFixed(0),
      region: d.operating_region, rated: false,
    };
  }
  return {
    head: u.num(c.rated_head_m, 'head'), eff: c.rated_efficiency_pct.toFixed(1), power: u.num(c.rated_power_kw, 'power'),
    npshr: c.npshr_at_bep_m > 0 ? u.num(c.npshr_at_bep_m, 'head') : '--', margin: candidateNpshMargin(c, npsha) ?? NaN, trim: u.num(c.impeller_diameter_mm, 'length'),
    pct: c.pct_of_bep.toFixed(0), region: c.operating_region, rated: true,
  };
}

const marginText = (m: number, u: UnitFormat) => (isNaN(m) ? '--' : u.num(m, 'head'));

function CompareToggle({ c, compare, onToggle }: { c: PumpCandidate; compare: string[]; onToggle: (id: string) => void }) {
  const checked = compare.includes(c.pump_size_id);
  const full = !checked && compare.length >= MAX_COMPARE;
  return (
    <label
      className={`inline-flex items-center gap-1.5 text-xs max-md:gap-2 max-md:py-2 max-md:text-sm ${full ? 'text-ink-muted' : 'cursor-pointer text-ink-soft hover:text-ink'}`}
      title={full ? `Compare up to ${MAX_COMPARE} pumps at a time` : undefined}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={full}
        onChange={() => onToggle(c.pump_size_id)}
        className="h-4 w-4"
      />
      Compare
    </label>
  );
}

function ComparePanel({ candidates, npsha, dutyFlow, dutyHead, onSelect, onRemove, onClear }: {
  candidates: PumpCandidate[]; npsha: number; dutyFlow: number; dutyHead: number;
  onSelect: (c: PumpCandidate) => void; onRemove: (id: string) => void; onClear: () => void;
}) {
  const u = useUnits();
  const rows = candidates.map(c => rowValues(c, npsha, u));
  // Highlight the best value in a row when there is something to compare.
  const best = (vals: number[], higher: boolean) => {
    if (vals.length < 2 || vals.some(v => isNaN(v))) return -1;
    const target = higher ? Math.max(...vals) : Math.min(...vals);
    return vals.filter(v => v === target).length === 1 ? vals.indexOf(target) : -1;
  };
  const lines: { label: string; cells: string[]; best: number }[] = [
    { label: `Head (${u.label('head')})`, cells: rows.map(r => r.head), best: -1 },
    { label: 'Efficiency (%)', cells: rows.map(r => r.eff), best: best(rows.map(r => Number(r.eff)), true) },
    { label: `Power (${u.label('power')})`, cells: rows.map(r => r.power), best: best(rows.map(r => Number(r.power)), false) },
    { label: `NPSH required (${u.label('head')})`, cells: rows.map(r => r.npshr), best: best(rows.map(r => Number(r.npshr)), false) },
    { label: `NPSH margin (${u.label('head')})`, cells: rows.map(r => marginText(r.margin, u)), best: best(rows.map(r => r.margin), true) },
    { label: '% of BEP flow', cells: rows.map(r => `${r.pct}%`), best: best(rows.map(r => Math.abs(100 - Number(r.pct))), false) },
    { label: `Impeller (${u.label('length')})`, cells: rows.map(r => r.trim), best: -1 },
    { label: 'Speed (rpm)', cells: candidates.map(c => String(c.speed_rpm)), best: -1 },
    { label: 'Score', cells: candidates.map(c => c.score.toFixed(0)), best: best(candidates.map(c => c.score), true) },
  ];
  return (
    <section className="card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2 mb-2">
        <h3 className="text-base font-semibold text-ink">Comparison</h3>
        <button type="button" onClick={onClear} className="link text-sm max-sm:py-2">Clear</button>
      </div>
      <CompareChart candidates={candidates} dutyFlow={dutyFlow} dutyHead={dutyHead} />
      <div className="overflow-x-auto mt-3">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="text-left font-normal text-ink-muted pr-3 pb-2"></th>
              {candidates.map((c, i) => (
                <th key={c.pump_size_id} className="text-right align-bottom px-1 sm:px-2 pb-2 min-w-[4.5rem] sm:min-w-[9rem]">
                  <span className="inline-block w-2.5 h-2.5 rounded-full mr-1.5" style={{ background: COMPARE_COLORS[i % COMPARE_COLORS.length] }} />
                  <span className="font-semibold text-ink break-words">{c.model_code}</span>
                  <div className="tabular-nums font-normal text-xs text-ink-muted break-words">{c.size_designation}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-line">
              <td className="py-1.5 pr-2 text-ink-muted sm:whitespace-nowrap">Operating region</td>
              {rows.map((r, i) => <td key={i} className="py-1.5 px-1 sm:px-2 text-right"><RegionBadge region={r.region} /></td>)}
            </tr>
            {candidates.some(c => doeBadge(c.doe)) && (
              <tr className="border-t border-line">
                <td className="py-1.5 pr-2 text-ink-muted sm:whitespace-nowrap">DOE PEI</td>
                {candidates.map(c => (
                  <td key={c.pump_size_id} className="py-1.5 px-1 sm:px-2 text-right tabular-nums text-ink-soft">
                    {c.doe ? (peiText(c.doe) ?? doeBadge(c.doe)?.text ?? '') : ''}
                  </td>
                ))}
              </tr>
            )}
            {candidates.some(c => c.certification_fit) && (
              <tr className="border-t border-line align-top">
                <td className="py-1.5 pr-2 text-ink-muted sm:whitespace-nowrap">Certifications</td>
                {candidates.map(c => <td key={c.pump_size_id} className="py-1.5 px-1 sm:px-2 text-right"><CertTag c={c} /></td>)}
              </tr>
            )}
            {lines.map(l => (
              <tr key={l.label} className="border-t border-line">
                <td className="py-1.5 pr-2 text-ink-muted sm:whitespace-nowrap">{l.label}</td>
                {l.cells.map((v, i) => (
                  <td key={i} className={`py-1.5 px-1 sm:px-2 text-right tabular-nums ${l.best === i ? 'font-bold text-ok' : 'text-ink'}`}>{v}</td>
                ))}
              </tr>
            ))}
            <tr className="border-t border-line">
              <td></td>
              {candidates.map(c => (
                <td key={c.pump_size_id} className="pt-2 px-1 sm:px-2">
                  <div className="flex flex-col-reverse items-end gap-1.5 sm:flex-row sm:justify-end sm:items-center sm:gap-2">
                    <button type="button" onClick={() => onRemove(c.pump_size_id)} className="link text-sm max-sm:py-2">Remove</button>
                    <button type="button" onClick={() => onSelect(c)} className="btn btn-sm">Select</button>
                  </div>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-ink-muted">Bold green marks the best value in a row.</p>
    </section>
  );
}

function ResultGroup({ title, note, candidates, rankOf, npsha, dutyFlow, dutyHead, onSelect, compare, onToggleCompare, first: limit = 5 }: {
  title: string; note?: string; candidates: PumpCandidate[]; rankOf: Map<string, number>; npsha: number;
  dutyFlow: number; dutyHead: number;
  onSelect: (c: PumpCandidate) => void; compare: string[]; onToggleCompare: (id: string) => void;
  /** Simple view: how many are listed before "Show more" */
  first?: number;
}) {
  const u = useUnits();
  const sales = useSalesView();
  // Pumps whose details were opened
  const [toggled, setToggled] = useState<string[]>([]);
  const toggle = (id: string) => setToggled(t => (t.includes(id) ? t.filter(x => x !== id) : [...t, id]));
  const [all, setAll] = useState(false);
  const first = !sales || all ? candidates.length : limit;
  // One more than the limit is shown rather than hidden behind a button
  const shown = candidates.length === first + 1 && first > 0 ? candidates : candidates.slice(0, first);
  const hidden = candidates.length - shown.length;
  // Sorting slides the pumps to their new places
  const list = useReorder<HTMLElement>(shown.map(c => c.pump_size_id).join());

  const px = sales ? 'px-3' : 'px-2';
  const th = `${px} py-2 text-xs font-medium text-ink-muted whitespace-nowrap`;
  const td = `${px} pt-4 pb-3 text-right text-sm tabular-nums text-ink whitespace-nowrap`;
  const best = (c: PumpCandidate) => rankOf.get(c.pump_size_id) === 1;
  const unit = (q: Quantity | '%') => <span className={sales ? '' : 'block'}>{sales ? ', ' : ''}{q === '%' ? '%' : u.label(q)}</span>;
  const selectButton = (c: PumpCandidate, className = '') => (
    <button type="button" onClick={() => onSelect(c)} className={`btn ${best(c) ? 'btn-primary' : ''} ${className}`}>Select</button>
  );
  const scoreButton = (c: PumpCandidate, open: boolean) => (
    <button
      type="button"
      aria-expanded={open}
      onClick={() => toggle(c.pump_size_id)}
      className="tabular-nums font-semibold text-ink underline decoration-line-strong decoration-dotted underline-offset-4 hover:decoration-ink"
      aria-label={`Score ${c.score.toFixed(0)}, show how it was built`}
    >
      {c.score.toFixed(0)}
    </button>
  );
  const names = (c: PumpCandidate) => (
    <>
      {best(c) && <div className="text-sm font-semibold text-brand">Best match</div>}
      <div className={`font-semibold text-ink break-words ${best(c) ? 'text-lg' : 'text-base'}`}>{c.model_code}</div>
      <div className="text-xs text-ink-muted break-words">{c.size_designation}</div>
      <div className="text-xs text-ink-muted">{c.hi_type_code}, {speedText(c)}</div>
      <DoeTag c={c} />
      <CertTag c={c} besideIssues />
    </>
  );

  return (
    <section ref={list}>
      <h3 className="text-base font-semibold text-ink">{title} <span className="font-normal text-ink-muted">({candidates.length})</span></h3>
      {note && <p className="text-sm text-ink-muted">{note}</p>}

      {/* Phones: one panel, a block per pump */}
      {shown.length > 0 && <div className="card mt-2 divide-y divide-line md:hidden">
        {shown.map((c, i) => {
          const v = rowValues(c, npsha, u);
          const open = toggled.includes(c.pump_size_id);
          return (
            <div key={c.pump_size_id} data-flip={c.pump_size_id} style={{ '--i': i } as CSSProperties} className="anim-rise p-4">
              <div className="flex gap-3">
                <span className={`w-5 shrink-0 text-base font-semibold tabular-nums ${best(c) ? 'text-brand' : 'text-ink-muted'}`}>{rankOf.get(c.pump_size_id)}</span>
                <div className="min-w-0">{names(c)}</div>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-x-3">
                <Stat label="Efficiency" value={`${v.eff}%`} />
                <Stat label="Power" value={`${v.power} ${u.label('power')}`} />
                <Stat label="NPSH margin" value={isNaN(v.margin) ? '--' : u.fmt(v.margin, 'head')} bad={v.margin < 0} />
              </div>
              <Issues issues={fitIssues(c, npsha, u)} />
              <div className="mt-3 flex items-center gap-4">
                <button type="button" aria-expanded={open} onClick={() => toggle(c.pump_size_id)} className="link py-2 text-sm">{open ? 'Hide details' : 'Details'}</button>
                <CompareToggle c={c} compare={compare} onToggle={onToggleCompare} />
                {selectButton(c, 'ml-auto px-6')}
              </div>
              {open && <PumpDetails c={c} v={v} dutyFlow={dutyFlow} dutyHead={dutyHead} />}
            </div>
          );
        })}
      </div>}

      {/* Tablets and up: table */}
      {shown.length > 0 && <div className="card mt-2 hidden overflow-x-auto md:block">
        <table className="w-full">
          <thead>
            <tr className="border-b border-line align-bottom">
              <th className={`${th} pl-5 text-left`} colSpan={2}>Pump</th>
              <th className={`${th} w-40 text-left max-xl:hidden`}>Curve and duty point</th>
              {!sales && <th className={`${th} w-24 text-right max-xl:hidden`}>Head{unit('head')}</th>}
              <th className={`${th} ${sales ? 'w-28' : 'w-20'} text-right`}>Efficiency{unit('%')}</th>
              <th className={`${th} ${sales ? 'w-28' : 'w-16'} text-right`}>Power{unit('power')}</th>
              <th className={`${th} ${sales ? 'w-36' : 'w-24'} text-right`}>NPSH margin{unit('head')}</th>
              {!sales && <th className={`${th} w-20 text-right`}>BEP flow{unit('%')}</th>}
              <th className={`${th} w-16 text-right`}>Score</th>
              <th className="sticky right-0 w-32 bg-white"></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((c, i) => {
              const v = rowValues(c, npsha, u);
              const issues = fitIssues(c, npsha, u);
              const open = toggled.includes(c.pump_size_id);
              const bg = compare.includes(c.pump_size_id) ? 'bg-brand-soft' : 'bg-white';
              return (
                <Fragment key={c.pump_size_id}>
                  <tr data-flip={`row-${c.pump_size_id}`} style={{ '--i': i } as CSSProperties} className={`anim-rise border-t border-line align-top first:border-t-0 ${bg}`}>
                    <td className={`w-11 min-w-[2.75rem] pb-3 pl-5 pt-4 text-base font-semibold tabular-nums ${best(c) ? 'text-brand' : 'text-ink-muted'}`}>{rankOf.get(c.pump_size_id)}</td>
                    <td className={`${px} min-w-[11rem] pb-3 pt-4`}>{names(c)}</td>
                    <td className={`${px} py-3 max-xl:hidden`}>
                      {v.rated
                        ? <span className="block w-32 text-xs text-ink-muted">{NO_CURVE}</span>
                        : <CurveThumb candidate={c} dutyFlow={dutyFlow} dutyHead={dutyHead} />}
                    </td>
                    {!sales && <td className={`${td} max-xl:hidden`}>{v.head}<Second>{v.trim} {u.label('length')} trim</Second></td>}
                    <td className={td}>{v.eff}</td>
                    <td className={td}>{v.power}</td>
                    <td className={`${td} ${v.margin < 0 ? '!text-bad' : ''}`}>{marginText(v.margin, u)}{!sales && <Second>{v.npshr} required</Second>}</td>
                    {!sales && <td className={td}>{v.pct} <span className="block"><RegionBadge region={v.region} /></span></td>}
                    <td className={td}>{scoreButton(c, open)}</td>
                    <td className={`sticky right-0 py-3 pl-3 pr-5 ${bg}`}>
                      <div className="flex flex-col items-end gap-2">
                        {selectButton(c)}
                        <CompareToggle c={c} compare={compare} onToggle={onToggleCompare} />
                      </div>
                    </td>
                  </tr>
                  {(issues.length > 0 || open) && (
                    <tr data-flip={`more-${c.pump_size_id}`} style={{ '--i': i } as CSSProperties} className={`anim-rise ${bg}`}>
                      <td></td>
                      <td colSpan={11} className={`${px} pb-4 pr-5`}>
                        <Issues issues={issues} />
                        {open && <PumpDetails c={c} v={v} dutyFlow={dutyFlow} dutyHead={dutyHead} />}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>}

      {hidden > 0 && (
        <button type="button" onClick={() => setAll(true)} className="btn mt-3">
          {shown.length === 0 ? `Show ${hidden === 1 ? 'it' : `these ${hidden}`}` : `Show ${hidden} more`}
        </button>
      )}
    </section>
  );
}

/** A related figure under the main one of a cell. */
function Second({ children }: { children: ReactNode }) {
  return <span className="block text-xs font-normal text-ink-muted">{children}</span>;
}

const NO_CURVE = 'Catalog rated values; no curve on file.';

/** Everything about a result that is not in its line, and how the score came about. */
function PumpDetails({ c, v, dutyFlow, dutyHead }: { c: PumpCandidate; v: Row; dutyFlow: number; dutyHead: number }) {
  const u = useUnits();
  const region = REGIONS[v.region] ?? REGIONS.outside;
  const facts = [
    ['Impeller', `${v.trim} ${u.label('length')}`],
    ['Head at the duty flow', `${v.head} ${u.label('head')}`],
    ['NPSH required', v.npshr === '--' ? '--' : `${v.npshr} ${u.label('head')}`],
    ['Speed', speedText(c)],
    ['Duty flow', `${v.pct}% of best efficiency flow, ${region.short}`],
  ];
  return (
    <div className="mt-2 grid gap-x-12 gap-y-4 border-t border-line pt-3 md:grid-cols-2">
      <div>
        <dl className="space-y-1 text-sm">
          {facts.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4">
              <dt className="shrink-0 text-ink-muted">{label}</dt>
              <dd className="text-right tabular-nums text-ink">{value}</dd>
            </div>
          ))}
        </dl>
        {v.rated
          ? <p className="mt-2 text-sm text-ink-muted">{NO_CURVE}</p>
          : <div className="mt-3 xl:hidden"><CurveThumb candidate={c} dutyFlow={dutyFlow} dutyHead={dutyHead} /></div>}
      </div>
      {c.score_breakdown && (
        <div>
          <p className="mb-1 text-sm font-semibold text-ink">How the score was built</p>
          <ScoreBreakdown c={c} />
        </div>
      )}
    </div>
  );
}

/** What a duty point is, drawn with the numbers being typed. Not a real pump's curve. */
function DutySketch({ flow, head }: { flow: string; head: string }) {
  return (
    <svg viewBox="0 0 560 250" className="mb-6 w-full max-w-xl max-lg:hidden" role="img" aria-label={`Sketch of a pump curve through the duty point, ${flow} at ${head}`}>
      <path d="M50 14V210H540" fill="none" stroke={CHART.axis} />
      <path d="M50 118H320V210" fill="none" stroke={CHART.axis} strokeDasharray="4 5" />
      <path pathLength={1} className="anim-draw" d="M50 58C190 60 270 88 320 118S430 176 480 200" fill="none" stroke={CHART.head} strokeWidth="3" strokeLinecap="round" />
      <circle cx="320" cy="118" r="7" fill={CHART.duty} stroke="#fff" strokeWidth="2" className="anim-dot" />
      <g fill={CHART.ink} fontSize="17" fontWeight="600">
        <text x="334" y="106">{flow} at {head}</text>
      </g>
      <g fill={CHART.label} fontSize="14">
        <text x="540" y="232" textAnchor="end">Flow</text>
        <text x="40" y="26" textAnchor="end">Head</text>
      </g>
    </svg>
  );
}

function Stat({ label, value, bad }: { label: string; value: string; bad?: boolean }) {
  return (
    <div>
      <div className="text-xs text-ink-muted">{label}</div>
      <div className={`text-sm font-semibold tabular-nums ${bad ? 'text-bad' : 'text-ink'}`}>{value}</div>
    </div>
  );
}

function Issues({ issues }: { issues: string[] }) {
  if (issues.length === 0) return null;
  return (
    <ul className="space-y-0.5 max-md:mt-3">
      {issues.map(msg => (
        <li key={msg} className="flex gap-2 text-sm text-warn"><span aria-hidden="true">!</span>{msg}</li>
      ))}
    </ul>
  );
}

function ScoreBreakdown({ c }: { c: PumpCandidate }) {
  return (
    <span className="block max-w-xs space-y-1 text-sm">
      {(c.score_breakdown ?? []).map(b => (
        <span key={b.label} className="flex justify-between gap-3">
          <span className="text-ink-muted">{b.label}</span>
          <span className={`tabular-nums ${b.points < 0 ? 'text-bad' : 'text-ink-soft'}`}>
            {b.points > 0 && b.label !== 'Base score' ? '+' : ''}{b.points.toFixed(1)}
          </span>
        </span>
      ))}
      <span className="flex justify-between gap-3 border-t border-line pt-1 font-semibold text-ink">
        <span>Score</span>
        <span className="tabular-nums">{c.score.toFixed(1)}</span>
      </span>
    </span>
  );
}

const REGIONS: Record<string, { tone: string; meaning: string; short: string }> = {
  POR: { tone: 'text-ok', meaning: 'Preferred operating region', short: 'preferred range' },
  AOR: { tone: 'text-warn', meaning: 'Allowable operating region', short: 'allowable range' },
  outside: { tone: 'text-bad', meaning: 'Outside the allowable operating region', short: 'outside the allowable range' },
};

function RegionBadge({ region }: { region: string }) {
  const r = REGIONS[region] ?? REGIONS.outside;
  return <span title={r.meaning} className={`text-xs font-medium ${r.tone}`}>{region}</span>;
}

/** DOE class and PEI of a candidate as entered in model setup, or what is missing */
function DoeTag({ c }: { c: PumpCandidate }) {
  const sales = useSalesView();
  const b = doeBadge(c.doe);
  if (!b || !c.doe) return null;
  // Simple view: catalog set-up gaps (scope not set, PEI not entered, not covered) are for engineering
  if (sales && !['rated', 'above_limit'].includes(c.doe.status)) return null;
  const pei = peiText(c.doe);
  return (
    <div className="text-xs text-ink-muted" title={c.doe.note ?? undefined}>
      <span className={{ ok: '', warn: 'text-warn', bad: 'font-medium text-bad', muted: '' }[b.tone]}>{b.text}</span>
      {pei && <span className="tabular-nums">, {pei}</span>}
    </div>
  );
}

/** Whether the pump can meet the certifications of the search. What rules a pump out is in its issues; what is left to check opens here. */
function CertTag({ c, besideIssues }: { c: PumpCandidate; besideIssues?: boolean }) {
  const fit = c.certification_fit;
  if (!fit) return null;
  const codes = (status: string) => fit.checks.filter(k => k.status === status).map(k => k.code).join(', ');
  if (fit.status === 'can') {
    return <div className="text-xs text-ok" title={codes('can')}>{'\u2713'} Can meet certifications</div>;
  }
  // The issues under the pump already say it, with the reason
  if (fit.status === 'cannot') return besideIssues ? null : <div className="text-xs text-bad">Cannot meet {codes('cannot')}</div>;
  return (
    <details className="text-xs text-ink-muted">
      <summary className="cursor-pointer text-warn max-sm:py-1.5">To check: {codes('check')}</summary>
      <ul className="mt-1 space-y-0.5 max-w-[16rem]">
        {fit.checks.filter(k => k.status === 'check').map(k => <li key={k.code}>{k.code}: {k.reason}</li>)}
      </ul>
    </details>
  );
}
