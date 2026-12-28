import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DRIVE_ISSUE_TEXT, driveFit, motorFullLoadAmps, readSystemInputs, recommendDrive, type DriveFit } from '@magnum-opus/shared';
import { apiGet } from '../lib/api';
import { useUnits } from '../lib/units';
import { useConfigurationStore, type ConfigurationData } from '../stores/configurationStore';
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

const chip = (on: boolean) => `inline-flex min-h-[2.25rem] items-center rounded border px-3 text-sm ${
  on ? 'border-brand bg-brand-soft font-medium text-brand' : 'border-line-strong bg-white text-ink-soft hover:border-ink-muted hover:bg-tone'}`;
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

  // One line saying what is chosen, until someone wants to add or change it
  if (!browse) {
    const warnings = selectedFit ? selectedFit.issues.filter(i => !selectedFit.ok || i === 'not_inverter_duty') : [];
    return (
      <section aria-labelledby="drive-heading" className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h2 id="drive-heading" className="text-base font-semibold text-ink">Variable speed drive</h2>
            {selected ? (
              <>
                <p className="mt-1 text-xl font-bold tabular-nums text-ink">{selected.output_current_a} A, {selected.voltage}</p>
                <p className="text-sm text-ink-soft break-words">{selected.manufacturer} {selected.model_number}</p>
                <p className="text-sm text-ink-muted">{selected.enclosure}{selected.has_bypass ? ', with bypass' : ''}</p>
              </>
            ) : <p className="mt-1 text-sm text-ink-muted">None. The pump runs at a fixed speed.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {selected && <button type="button" onClick={() => choose(null)} className="btn">Remove</button>}
            <button type="button" onClick={() => setBrowse(true)} className="btn">
              {selected ? 'Change drive' : 'Add a drive'}
            </button>
          </div>
        </div>
        {warnings.map(i => <p key={i} className="mt-3 text-sm text-warn">{DRIVE_ISSUE_TEXT[i]}</p>)}
        {!selected && wantsSpeedControl && (
          <p className="mt-3 text-sm text-warn">
            The <Link to={`${base}/system`} className="underline">system for this pump</Link> is set to variable speed, so it needs a drive.
          </p>
        )}
      </section>
    );
  }

  return (
    <section aria-labelledby="drive-heading">
      <div className="card mb-3 space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 max-w-prose">
            <h2 id="drive-heading" className="text-base font-semibold text-ink">Variable speed drive</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Optional. Its output current must cover the motor's full load current at the same voltage.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {recommended && recommended.id !== selectedId && (
              <button type="button" onClick={() => choose(recommended.id)} className="btn btn-primary">
                Use recommended drive: {recommended.outputCurrentA} A
              </button>
            )}
            <button type="button" onClick={() => setBrowse(false)} className="btn">Close the list</button>
          </div>
        </div>

        {m && amps ? (
          <dl className="flex flex-wrap gap-x-8 gap-y-3 border-t border-line pt-3 text-sm">
            <div>
              <dt className="text-xs text-ink-muted">Motor</dt>
              <dd className="font-semibold tabular-nums text-ink">{motor!.modelNumber || power(m.powerKw)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Full load current</dt>
              <dd className="font-semibold tabular-nums text-ink">
                {amps.amps !== null ? `${amps.amps} A` : '--'}
                {amps.amps !== null && amps.estimated && <span className="ml-1 text-xs font-normal text-ink-muted">estimated</span>}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Voltage</dt>
              <dd className="font-semibold tabular-nums text-ink">{m.voltage}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Inverter duty</dt>
              <dd className={`font-semibold ${m.isInverterDuty ? 'text-ink' : 'text-warn'}`}>{m.isInverterDuty ? 'Yes' : 'No'}</dd>
            </div>
          </dl>
        ) : (
          <p className="text-sm text-warn">Select a motor above first. The drive is sized on the motor's full load current.</p>
        )}
        {amps?.estimated && amps.amps !== null && (
          <p className="text-xs text-ink-muted">
            The motor has no full load current in the catalog, so it is estimated from its power, voltage and efficiency.{' '}
            <Link to="/catalog?tab=motors" className="link">Add it to the motor</Link> to size on the nameplate value.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-ink-soft">
          {enclosures.length > 1 && (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Drive enclosure">
              <span className="mr-1 max-sm:w-full">Enclosure</span>
              <button type="button" aria-pressed={!enclosure} onClick={() => setEnclosure('')} className={chip(!enclosure)}>Any</button>
              {enclosures.map(e => (
                <button key={e} type="button" aria-pressed={enclosure === e} onClick={() => setEnclosure(e)} className={chip(enclosure === e)}>{e}</button>
              ))}
            </div>
          )}
          <label className="flex items-center gap-2 py-1.5 cursor-pointer">
            <input type="checkbox" checked={bypassOnly} onChange={e => setBypassOnly(e.target.checked)} className="h-4 w-4" />
            With bypass only
          </label>
        </div>

        {selected && selectedFit && selectedFit.issues.length > 0 && (
          <ul className="space-y-1 text-sm">
            {selectedFit.issues.map(issue => (
              <li key={issue} className={selectedFit.ok && issue !== 'not_inverter_duty' ? 'text-ink-muted' : 'text-warn'}>{DRIVE_ISSUE_TEXT[issue]}</li>
            ))}
          </ul>
        )}
        {!selected && wantsSpeedControl && (
          <p className="text-sm text-warn">
            The <Link to={`${base}/system`} className="underline">system for this pump</Link> is set to variable speed, so it needs a drive.
          </p>
        )}
        {m && drives && filtered.length > 0 && !recommended && (
          <p className="text-sm text-warn">No drive in this list covers the motor's current at its voltage. Try another enclosure, or add one under Catalog, Drives.</p>
        )}
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm lg:whitespace-nowrap">
          <thead>
            <tr className="border-b border-line text-xs">
              <th className="text-left px-3 py-2.5 font-medium text-ink-muted">Drive</th>
              <th className="text-right px-3 py-2.5 font-medium text-ink-muted max-md:hidden">Output current</th>
              <th className="text-right px-3 py-2.5 font-medium text-ink-muted max-md:hidden">Motor load</th>
              <th className="text-right px-3 py-2.5 font-medium text-ink-muted max-md:hidden">Nominal power</th>
              <th className="text-left px-3 py-2.5 font-medium text-ink-muted max-md:hidden">Voltage</th>
              <th className="text-left px-3 py-2.5 font-medium text-ink-muted max-md:hidden">Enclosure</th>
              <th className="text-left px-3 py-2.5 font-medium text-ink-muted max-md:hidden">Bypass</th>
              <th className="px-3 py-2"><span className="sr-only">Choose</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            <tr className={selectedId === null ? 'bg-brand-soft' : 'hover:bg-ground'}>
              <td className="px-3 py-2.5 font-medium text-ink md:whitespace-normal">
                No drive
                <div className="text-xs font-normal text-ink-muted">Fixed speed, started across the line or by a starter that is not part of this pump.</div>
              </td>
              <td colSpan={6} className="max-md:hidden" />
              <td className="px-3 py-2 text-right">
                <SelectButton selected={selectedId === null} onClick={() => choose(null)} label="No drive" />
              </td>
            </tr>
            {short.map(d => {
              const f = fitOf(d);
              const isSelected = d.id === selectedId;
              return (
                <tr key={d.id} className={isSelected ? 'bg-brand-soft' : 'hover:bg-ground'}>
                  <td className="px-3 py-2.5 text-ink">
                    <div className="break-words font-medium">{d.model_number}</div>
                    <div className="text-xs text-ink-muted md:hidden">
                      {[`${d.output_current_a} A`, f?.load != null && `${Math.round(f.load * 100)}% motor load`, power(d.power_kw), d.voltage, d.enclosure, d.has_bypass && 'bypass'].filter(Boolean).join(', ')}
                    </div>
                    <div className="text-xs">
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
                  <td className="px-3 py-2.5 max-md:hidden tabular-nums text-right font-semibold text-ink">{d.output_current_a} A</td>
                  <td className={`px-3 py-2.5 max-md:hidden tabular-nums text-right ${f?.load != null && f.load > 1 ? 'text-warn' : 'text-ink-muted'}`}>
                    {f?.load != null ? `${Math.round(f.load * 100)}%` : ''}
                  </td>
                  <td className="px-3 py-2.5 max-md:hidden tabular-nums text-right text-ink-muted">{power(d.power_kw)}</td>
                  <td className="px-3 py-2.5 max-md:hidden text-ink-soft">{d.voltage}</td>
                  <td className="px-3 py-2.5 max-md:hidden text-ink-soft">{d.enclosure}</td>
                  <td className="px-3 py-2.5 max-md:hidden">{d.has_bypass ? 'Yes' : ''}</td>
                  <td className="px-3 py-2 text-right">
                    <SelectButton selected={isSelected} onClick={() => choose(d.id)} label={d.model_number} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-muted">
        {drives === null && <span>Loading drives...</span>}
        {drives !== null && all.length === 0 && (
          <span>There are no drives in the catalog yet. <Link to="/catalog?tab=drives" className="link">Add drives</Link></span>
        )}
        {m && sorted.length > short.length && (
          <button type="button" onClick={() => setShowAll(true)} className="link py-1.5">Show all {sorted.length} drives</button>
        )}
        {m && showAll && sorted.length > 6 && (
          <button type="button" onClick={() => setShowAll(false)} className="link py-1.5">Show only the ones that fit</button>
        )}
        {all.length > 0 && <Link to="/catalog?tab=drives" className="link">Manage drives in the catalog</Link>}
      </div>
    </section>
  );
}

function SelectButton({ selected, onClick, label }: { selected: boolean; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={selected ? `${label}, selected` : `Select ${label}`}
      className={`btn ${selected ? 'border-brand !bg-brand-soft text-brand' : ''}`}
    >
      {selected ? 'Selected' : 'Select'}
    </button>
  );
}
