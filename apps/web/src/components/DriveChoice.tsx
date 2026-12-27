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
  on ? 'border-blue-500/60 bg-blue-500/15 text-blue-200' : 'border-zinc-700 text-zinc-400 hover:border-zinc-500'}`;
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
      <section aria-labelledby="drive-heading" className="mt-4 rounded-lg border border-zinc-800 bg-zinc-900 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 id="drive-heading" className="text-sm font-semibold text-zinc-100">Variable speed drive</h3>
            <p className="mt-0.5 text-xs text-zinc-400 break-words">
              {selected ? `${selected.manufacturer} ${selected.model_number} \u00B7 ${selected.output_current_a} A \u00B7 ${selected.enclosure}` : 'None. The pump runs at a fixed speed.'}
            </p>
          </div>
          <div className="flex gap-2">
            {selected && <button type="button" onClick={() => choose(null)} className="px-3 py-1.5 text-sm rounded text-zinc-400 hover:text-zinc-200">Remove</button>}
            <button type="button" onClick={() => setBrowse(true)} className="px-3 py-1.5 text-sm rounded border border-zinc-600 text-zinc-200 hover:bg-zinc-800">
              {selected ? 'Change drive' : 'Add a drive'}
            </button>
          </div>
        </div>
        {warnings.map(i => <p key={i} className="mt-2 text-xs text-amber-400">{DRIVE_ISSUE_TEXT[i]}</p>)}
        {!selected && wantsSpeedControl && (
          <p className="mt-2 text-xs text-amber-400">
            The <Link to={`${base}/system`} className="underline">system for this pump</Link> is set to variable speed, so it needs a drive.
          </p>
        )}
      </section>
    );
  }

  return (
    <section aria-labelledby="drive-heading" className="mt-6">
      <div className="mb-3 p-3 sm:p-4 border border-zinc-800 rounded-lg bg-zinc-900 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="drive-heading" className="text-sm font-semibold text-zinc-100">Variable speed drive</h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Optional. A drive is sized on its output current, which must cover the motor's full load current at the same voltage.
            </p>
          </div>
          {recommended && recommended.id !== selectedId && (
            <button onClick={() => choose(recommended.id)} className="px-3 py-1.5 rounded bg-blue-600 text-white text-xs font-medium hover:bg-blue-500">
              Use recommended drive: {recommended.outputCurrentA} A
            </button>
          )}
        </div>

        {m && amps ? (
          <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <div>
              <dt className="text-[11px] text-zinc-500">Motor</dt>
              <dd className="font-mono text-zinc-100">{motor!.modelNumber || power(m.powerKw)}</dd>
            </div>
            <div>
              <dt className="text-[11px] text-zinc-500">Full load current</dt>
              <dd className="font-mono text-zinc-100">
                {amps.amps !== null ? `${amps.amps} A` : '--'}
                {amps.amps !== null && amps.estimated && <span className="ml-1 font-sans text-[11px] text-zinc-500">estimated</span>}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-zinc-500">Voltage</dt>
              <dd className="font-mono text-zinc-100">{m.voltage}</dd>
            </div>
            <div>
              <dt className="text-[11px] text-zinc-500">Inverter duty</dt>
              <dd className={m.isInverterDuty ? 'text-zinc-100' : 'text-amber-400'}>{m.isInverterDuty ? 'Yes' : 'No'}</dd>
            </div>
          </dl>
        ) : (
          <p className="text-xs text-amber-400">Select a motor above first. The drive is sized on the motor's full load current.</p>
        )}
        {amps?.estimated && amps.amps !== null && (
          <p className="text-xs text-zinc-500">
            The motor has no full load current in the catalog, so it is estimated from its power, voltage and efficiency.{' '}
            <Link to="/catalog" state={{ tab: 'Motors' }} className="text-blue-400 hover:text-blue-300">Add it to the motor</Link> to size on the nameplate value.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-400">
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
            <input type="checkbox" checked={bypassOnly} onChange={e => setBypassOnly(e.target.checked)} className="rounded border-zinc-600 bg-zinc-800" />
            With bypass only
          </label>
        </div>

        {selected && selectedFit && selectedFit.issues.length > 0 && (
          <ul className="space-y-1 text-xs">
            {selectedFit.issues.map(issue => (
              <li key={issue} className={selectedFit.ok && issue !== 'not_inverter_duty' ? 'text-zinc-400' : 'text-amber-400'}>{DRIVE_ISSUE_TEXT[issue]}</li>
            ))}
          </ul>
        )}
        {!selected && wantsSpeedControl && (
          <p className="text-xs text-amber-400">
            The <Link to={`${base}/system`} className="underline">system for this pump</Link> is set to variable speed, so it needs a drive.
          </p>
        )}
        {m && drives && filtered.length > 0 && !recommended && (
          <p className="text-xs text-amber-400">No drive in this list covers the motor's current at its voltage. Try another enclosure, or add one under Catalog, Drives.</p>
        )}
      </div>

      <div className="border border-zinc-800 rounded-lg overflow-hidden">
        <div className="overflow-x-auto"><table className="max-lg:whitespace-nowrap w-full text-sm">
          <thead>
            <tr className="bg-zinc-900 border-b border-zinc-800">
              <th className="text-left px-3 py-2 text-zinc-400 font-medium">Drive</th>
              <th className="text-right px-3 py-2 text-zinc-400 font-medium">Output current</th>
              <th className="text-right px-3 py-2 text-zinc-400 font-medium">Motor load</th>
              <th className="text-right px-3 py-2 text-zinc-400 font-medium">Nominal power</th>
              <th className="text-left px-3 py-2 text-zinc-400 font-medium">Voltage</th>
              <th className="text-left px-3 py-2 text-zinc-400 font-medium">Enclosure</th>
              <th className="text-center px-3 py-2 text-zinc-400 font-medium">Bypass</th>
              <th className="px-3 py-2 sticky right-0 bg-zinc-900"></th>
            </tr>
          </thead>
          <tbody>
            <tr className={`border-b border-zinc-800 ${selectedId === null ? 'bg-blue-900/20' : 'hover:bg-zinc-800/50'}`}>
              <td className="px-3 py-2 text-zinc-100" colSpan={7}>
                No drive
                <div className="mt-0.5 text-[11px] text-zinc-500 whitespace-normal">Fixed speed, started across the line or by a starter that is not part of this pump.</div>
              </td>
              <td className="px-3 py-2 sticky right-0 bg-zinc-950 max-lg:shadow-[-8px_0_8px_-6px_rgba(0,0,0,0.6)]">
                <SelectButton selected={selectedId === null} onClick={() => choose(null)} label="No drive" />
              </td>
            </tr>
            {short.map(d => {
              const f = fitOf(d);
              const isSelected = d.id === selectedId;
              return (
                <tr key={d.id} className={`border-b border-zinc-800 transition-colors ${isSelected ? 'bg-blue-900/20' : 'hover:bg-zinc-800/50'}`}>
                  <td className="px-3 py-2 font-mono text-xs text-zinc-100">
                    {d.model_number}
                    <div className="mt-0.5 font-sans text-[11px] whitespace-normal max-md:max-w-[15rem]">
                      {!f ? (
                        <span className="text-zinc-500">{d.manufacturer}</span>
                      ) : d.id === recommended?.id ? (
                        <span className="text-green-400">Recommended: smallest drive that carries the motor</span>
                      ) : f.ok ? (
                        <span className="text-zinc-500">Fits{f.issues.includes('oversized') ? ', but more than twice the motor' : ''}</span>
                      ) : (
                        <span className="text-amber-400">
                          {[f.currentOk === false ? 'too little current for the motor' : null, f.voltageOk === false ? 'different voltage' : null, f.currentOk === null ? 'cannot be checked' : null]
                            .filter(Boolean).join(', ').replace(/^./, c => c.toUpperCase())}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2 font-mono text-right text-zinc-300">{d.output_current_a} A</td>
                  <td className={`px-3 py-2 font-mono text-right ${f?.load != null && f.load > 1 ? 'text-amber-400' : 'text-zinc-400'}`}>
                    {f?.load != null ? `${Math.round(f.load * 100)}%` : ''}
                  </td>
                  <td className="px-3 py-2 font-mono text-right text-zinc-400">{power(d.power_kw)}</td>
                  <td className="px-3 py-2 text-zinc-300">{d.voltage}</td>
                  <td className="px-3 py-2 text-zinc-300">{d.enclosure}</td>
                  <td className="px-3 py-2 text-center">{d.has_bypass ? '✓' : ''}</td>
                  <td className="px-3 py-2 sticky right-0 bg-zinc-950 max-lg:shadow-[-8px_0_8px_-6px_rgba(0,0,0,0.6)]">
                    <SelectButton selected={isSelected} onClick={() => choose(d.id)} label={d.model_number} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-500">
        {drives === null && <span>Loading drives...</span>}
        {drives !== null && all.length === 0 && (
          <span>There are no drives in the catalog yet. <Link to="/catalog" state={{ tab: 'Drives' }} className="text-blue-400 hover:text-blue-300">Add drives</Link></span>
        )}
        {m && sorted.length > short.length && (
          <button type="button" onClick={() => setShowAll(true)} className="text-blue-400 hover:text-blue-300">Show all {sorted.length} drives</button>
        )}
        {m && showAll && sorted.length > 6 && (
          <button type="button" onClick={() => setShowAll(false)} className="text-blue-400 hover:text-blue-300">Show only the ones that fit</button>
        )}
        {all.length > 0 && <Link to="/catalog" state={{ tab: 'Drives' }} className="hover:text-zinc-300">Manage drives in the catalog</Link>}
      </div>
    </section>
  );
}

function SelectButton({ selected, onClick, label }: { selected: boolean; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={selected ? `${label}, selected` : `Select ${label}`}
      className={`px-2 py-1 text-xs rounded ${selected ? 'bg-blue-600 text-white' : 'bg-zinc-800 text-zinc-300 border border-zinc-700 hover:bg-zinc-700'}`}
    >
      {selected ? 'Selected' : 'Select'}
    </button>
  );
}
