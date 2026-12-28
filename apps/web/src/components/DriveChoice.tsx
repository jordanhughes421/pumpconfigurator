import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DRIVE_ISSUE_TEXT, driveFit, motorFullLoadAmps, readSystemInputs, recommendDrive, type DriveFit } from '@magnum-opus/shared';
import { apiGet } from '../lib/api';
import { useUnits } from '../lib/units';
import { useConfigurationStore, type ConfigurationData } from '../stores/configurationStore';
import { useSalesView } from '../stores/viewModeStore';
import type { Drive } from './DrivesPanel';

// The variable speed drive of a pump, on the Motor step. Drives are sized on output
// current against the full load current of the motor chosen above.

export interface MotorForDriveChoice {
  modelNumber: string | null;
  powerKw: string | number;
  voltage: string;
  phase?: number | null;
  fullLoadEfficiency?: string | number | null;
  fullLoadAmps?: string | number | null;
  serviceFactor?: string | number | null;
  isInverterDuty?: boolean;
}

const chip = (on: boolean) => `px-2.5 py-1 rounded-full border text-xs transition-colors ${
  on ? 'border-brand-line bg-brand-soft text-brand' : 'border-line-strong text-ink-muted hover:border-ink-muted'}`;
const num = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? null : Number(v));

export function DriveChoice({ config, motor }: { config: ConfigurationData; motor: MotorForDriveChoice | null }) {
  const u = useUnits();
  const { updateConfiguration } = useConfigurationStore();
  const [drives, setDrives] = useState<Drive[] | null>(null);
  const [enclosure, setEnclosure] = useState('');
  const [bypassOnly, setBypassOnly] = useState(false);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => { apiGet<Drive[]>('/api/drives').then(setDrives).catch(() => setDrives([])); }, []);

  const selectedId = config.driveOptionId ?? null;
  const simple = useSalesView();
  const [browse, setBrowse] = useState(false);
  const choose = (id: string | null) => { setBrowse(false); return updateConfiguration(config.id, { drive_option_id: id }); };
  const base = `/projects/${config.projectId}/configure/${config.id}`;
  const wantsSpeedControl = readSystemInputs(config.systemCurve)?.variableSpeed === true;

  const m = motor && {
    powerKw: Number(motor.powerKw), voltage: motor.voltage, phase: motor.phase ?? 3,
    fullLoadEfficiency: num(motor.fullLoadEfficiency), fullLoadAmps: num(motor.fullLoadAmps),
    serviceFactor: num(motor.serviceFactor), isInverterDuty: motor.isInverterDuty,
  };
  const amps = m ? motorFullLoadAmps(m) : null;
  const asDrive = (d: Drive) => ({ powerKw: d.power_kw, outputCurrentA: d.output_current_a, voltage: d.voltage });
  const fitOf = (d: Drive): DriveFit | null => (m ? driveFit(m, asDrive(d)) : null);

  const all = drives ?? [];
  const enclosures = [...new Set(all.map(d => d.enclosure))].sort();
  const filtered = all.filter(d => (!enclosure || d.enclosure === enclosure) && (!bypassOnly || d.has_bypass));
  const recommended = m ? recommendDrive(m, filtered.map(d => ({ ...asDrive(d), id: d.id }))) : null;
  const sorted = [...filtered].sort((a, b) => {
    const fa = fitOf(a)?.ok ? 0 : 1, fb = fitOf(b)?.ok ? 0 : 1;
    return fa - fb || a.output_current_a - b.output_current_a || a.model_number.localeCompare(b.model_number);
  });
  // Without a motor nothing can be ranked, so the whole list is shown
  const short = m && !showAll ? sorted.filter(d => fitOf(d)?.ok || d.id === selectedId).slice(0, 6) : sorted;
  const selected = all.find(d => d.id === selectedId) ?? null;
  const selectedFit = selected ? fitOf(selected) : null;
  const power = (kw: number) => u.fmt(kw, 'power', u.system === 'us' ? 0 : 1);

  // Simple view: one line saying what is chosen, until someone wants to add or change it
  if (simple && !browse) {
    const warnings = selectedFit ? selectedFit.issues.filter(i => !selectedFit.ok || i === 'not_inverter_duty') : [];
    return (
      <section aria-labelledby="drive-heading" className="mt-4 rounded-lg border border-line bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 id="drive-heading" className="text-sm font-semibold text-ink">Variable speed drive</h3>
            <p className="mt-0.5 text-xs text-ink-muted break-words">
              {selected ? `${selected.manufacturer} ${selected.model_number} \u00B7 ${selected.output_current_a} A \u00B7 ${selected.enclosure}` : 'None. The pump runs at a fixed speed.'}
            </p>
          </div>
          <div className="flex gap-2">
            {selected && <button type="button" onClick={() => choose(null)} className="px-3 py-1.5 text-sm rounded text-ink-muted hover:text-ink-soft">Remove</button>}
            <button type="button" onClick={() => setBrowse(true)} className="px-3 py-1.5 text-sm rounded border border-line-strong text-ink-soft hover:bg-tone">
              {selected ? 'Change drive' : 'Add a drive'}
            </button>
          </div>
        </div>
        {warnings.map(i => <p key={i} className="mt-2 text-xs text-warn">{DRIVE_ISSUE_TEXT[i]}</p>)}
        {!selected && wantsSpeedControl && (
          <p className="mt-2 text-xs text-warn">
            The <Link to={`${base}/system`} className="underline">system for this pump</Link> is set to variable speed, so it needs a drive.
          </p>
        )}
      </section>
    );
  }

  return (
    <section aria-labelledby="drive-heading" className="mt-6">
      <div className="mb-3 p-3 sm:p-4 border border-line rounded-lg bg-white space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="drive-heading" className="text-sm font-semibold text-ink">Variable speed drive</h3>
            <p className="text-xs text-ink-muted mt-0.5">
              Optional. A drive is sized on its output current, which must cover the motor's full load current at the same voltage.
            </p>
          </div>
          {recommended && recommended.id !== selectedId && (
            <button onClick={() => choose(recommended.id)} className="px-3 py-1.5 rounded bg-brand text-white text-xs font-medium hover:bg-brand-dark">
              Use recommended drive: {recommended.outputCurrentA} A
            </button>
          )}
        </div>

        {m && amps ? (
          <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <div>
              <dt className="text-xs text-ink-muted">Motor</dt>
              <dd className="tabular-nums text-ink">{motor!.modelNumber || power(m.powerKw)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Full load current</dt>
              <dd className="tabular-nums text-ink">
                {amps.amps !== null ? `${amps.amps} A` : '--'}
                {amps.amps !== null && amps.estimated && <span className="ml-1 font-sans text-xs text-ink-muted">estimated</span>}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Voltage</dt>
              <dd className="tabular-nums text-ink">{m.voltage}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Inverter duty</dt>
              <dd className={m.isInverterDuty ? 'text-ink' : 'text-warn'}>{m.isInverterDuty ? 'Yes' : 'No'}</dd>
            </div>
          </dl>
        ) : (
          <p className="text-xs text-warn">Select a motor above first. The drive is sized on the motor's full load current.</p>
        )}
        {amps?.estimated && amps.amps !== null && (
          <p className="text-xs text-ink-muted">
            The motor has no full load current in the catalog, so it is estimated from its power, voltage and efficiency.{' '}
            <Link to="/catalog?tab=motors" className="text-brand hover:text-brand-dark">Add it to the motor</Link> to size on the nameplate value.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-muted">
          {enclosures.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Drive enclosure">
              <span className="mr-0.5">Enclosure</span>
              <button type="button" aria-pressed={!enclosure} onClick={() => setEnclosure('')} className={chip(!enclosure)}>Any</button>
              {enclosures.map(e => (
                <button key={e} type="button" aria-pressed={enclosure === e} onClick={() => setEnclosure(e)} className={chip(enclosure === e)}>{e}</button>
              ))}
            </div>
          )}
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={bypassOnly} onChange={e => setBypassOnly(e.target.checked)} className="rounded border-line-strong bg-white" />
            With bypass only
          </label>
        </div>

        {selected && selectedFit && selectedFit.issues.length > 0 && (
          <ul className="space-y-1 text-xs">
            {selectedFit.issues.map(issue => (
              <li key={issue} className={selectedFit.ok && issue !== 'not_inverter_duty' ? 'text-ink-muted' : 'text-warn'}>{DRIVE_ISSUE_TEXT[issue]}</li>
            ))}
          </ul>
        )}
        {!selected && wantsSpeedControl && (
          <p className="text-xs text-warn">
            The <Link to={`${base}/system`} className="underline">system for this pump</Link> is set to variable speed, so it needs a drive.
          </p>
        )}
        {m && drives && filtered.length > 0 && !recommended && (
          <p className="text-xs text-warn">No drive in this list covers the motor's current at its voltage. Try another enclosure, or add one under Catalog, Drives.</p>
        )}
      </div>

      <div className="border border-line rounded-lg overflow-hidden">
        <div className="overflow-x-auto"><table className="max-lg:whitespace-nowrap w-full text-sm">
          <thead>
            <tr className="bg-white border-b border-line">
              <th className="text-left px-3 py-2 text-ink-muted font-medium">Drive</th>
              <th className="text-right px-3 py-2 text-ink-muted font-medium">Output current</th>
              <th className="text-right px-3 py-2 text-ink-muted font-medium">Motor load</th>
              <th className="text-right px-3 py-2 text-ink-muted font-medium">Nominal power</th>
              <th className="text-left px-3 py-2 text-ink-muted font-medium">Voltage</th>
              <th className="text-left px-3 py-2 text-ink-muted font-medium">Enclosure</th>
              <th className="text-center px-3 py-2 text-ink-muted font-medium">Bypass</th>
              <th className="px-3 py-2 sticky right-0 bg-white"></th>
            </tr>
          </thead>
          <tbody>
            <tr className={`border-b border-line ${selectedId === null ? 'bg-brand-soft' : 'hover:bg-tone/50'}`}>
              <td className="px-3 py-2 text-ink" colSpan={7}>
                No drive
                <div className="mt-0.5 text-xs text-ink-muted whitespace-normal">Fixed speed, started across the line or by a starter that is not part of this pump.</div>
              </td>
              <td className="px-3 py-2 sticky right-0 bg-white max-lg:shadow-[-8px_0_8px_-6px_rgba(22,33,28,0.2)]">
                <SelectButton selected={selectedId === null} onClick={() => choose(null)} label="No drive" />
              </td>
            </tr>
            {short.map(d => {
              const f = fitOf(d);
              const isSelected = d.id === selectedId;
              return (
                <tr key={d.id} className={`border-b border-line transition-colors ${isSelected ? 'bg-brand-soft' : 'hover:bg-tone/50'}`}>
                  <td className="px-3 py-2 tabular-nums text-xs text-ink">
                    {d.model_number}
                    <div className="mt-0.5 font-sans text-xs whitespace-normal max-md:max-w-[15rem]">
                      {!f ? (
                        <span className="text-ink-muted">{d.manufacturer}</span>
                      ) : d.id === recommended?.id ? (
                        <span className="text-ok">Recommended: smallest drive that carries the motor</span>
                      ) : f.ok ? (
                        <span className="text-ink-muted">Fits{f.issues.includes('oversized') ? ', but more than twice the motor' : ''}</span>
                      ) : (
                        <span className="text-warn">
                          {[f.currentOk === false ? 'too little current for the motor' : null, f.voltageOk === false ? 'different voltage' : null, f.currentOk === null ? 'cannot be checked' : null]
                            .filter(Boolean).join(', ').replace(/^./, c => c.toUpperCase())}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2 tabular-nums text-right text-ink-soft">{d.output_current_a} A</td>
                  <td className={`px-3 py-2 tabular-nums text-right ${f?.load != null && f.load > 1 ? 'text-warn' : 'text-ink-muted'}`}>
                    {f?.load != null ? `${Math.round(f.load * 100)}%` : ''}
                  </td>
                  <td className="px-3 py-2 tabular-nums text-right text-ink-muted">{power(d.power_kw)}</td>
                  <td className="px-3 py-2 text-ink-soft">{d.voltage}</td>
                  <td className="px-3 py-2 text-ink-soft">{d.enclosure}</td>
                  <td className="px-3 py-2 text-center">{d.has_bypass ? '✓' : ''}</td>
                  <td className="px-3 py-2 sticky right-0 bg-white max-lg:shadow-[-8px_0_8px_-6px_rgba(22,33,28,0.2)]">
                    <SelectButton selected={isSelected} onClick={() => choose(d.id)} label={d.model_number} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
        {drives === null && <span>Loading drives...</span>}
        {drives !== null && all.length === 0 && (
          <span>There are no drives in the catalog yet. <Link to="/catalog?tab=drives" className="text-brand hover:text-brand-dark">Add drives</Link></span>
        )}
        {m && sorted.length > short.length && (
          <button type="button" onClick={() => setShowAll(true)} className="text-brand hover:text-brand-dark">Show all {sorted.length} drives</button>
        )}
        {m && showAll && sorted.length > 6 && (
          <button type="button" onClick={() => setShowAll(false)} className="text-brand hover:text-brand-dark">Show only the ones that fit</button>
        )}
        {all.length > 0 && <Link to="/catalog?tab=drives" className="hover:text-ink-soft">Manage drives in the catalog</Link>}
      </div>
    </section>
  );
}

function SelectButton({ selected, onClick, label }: { selected: boolean; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={selected ? `${label}, selected` : `Select ${label}`}
      className={`px-2 py-1 text-xs rounded ${selected ? 'bg-brand text-white' : 'bg-tone text-ink-soft border border-line-strong hover:bg-tone-strong'}`}
    >
      {selected ? 'Selected' : 'Select'}
    </button>
  );
}
