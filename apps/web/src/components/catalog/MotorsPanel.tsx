import { Loading } from '../Loading';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCatalogStore } from '../../stores/catalogStore';
import type { CatalogMotor } from '../../stores/catalogStore';
import { confirmDialog } from '../ConfirmDialog';
import { useUnits, type UnitFormat } from '../../lib/units';
import { count } from '../../lib/labels';
import { useSalesView } from '../../stores/viewModeStore';
import { Check, Facts, FormPanel, HEAD, Input, ListBar, ROW, ROW_ACTION, ROW_DELETE, Select, TABLE } from './fields';

/** Nameplate power in the selected system first, the other in brackets when known. */
function motorPower(m: CatalogMotor, u: UnitFormat): string {
  const kw = `${Number(m.powerKw)} kW`;
  const hp = m.powerHp ? `${Number(m.powerHp)} hp` : null;
  if (u.system === 'us') return hp ? `${hp} (${kw})` : u.fmt(Number(m.powerKw), 'power', 0);
  return hp ? `${kw} (${hp})` : kw;
}

/** What the motor is approved or suited for, in words. */
const listings = (m: CatalogMotor) => [m.isInverterDuty && 'inverter duty', m.ulListed && 'UL', m.fmApproved && 'FM', m.domesticManufactured && 'domestic'];

export function MotorsPanel() {
  const u = useUnits();
  const simple = useSalesView();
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

  const actions = (m: CatalogMotor) => (
    <>
      <button onClick={() => setEditingId(m.id)} className={ROW_ACTION}>Edit</button>
      <button onClick={async () => { if (await confirmDialog('Delete this motor?')) await deleteMotor(m.id); }} className={ROW_DELETE}>Delete</button>
    </>
  );

  return (
    <div>
      <ListBar note={count(filtered.length, 'motor')} search={search} onSearch={setSearch} label="Search motors" placeholder="Search motors...">
        <Link to="/catalog?tab=import" state={{ importKind: 'motors' }} className="btn">Import from Excel</Link>
        <button onClick={() => setShowCreate(true)} className="btn btn-primary">New motor</button>
      </ListBar>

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
        <div className="card divide-y divide-line md:hidden">
          {filtered.map(m => (
            editingId === m.id ? (
              <div key={m.id} className="p-2 pb-0">
                <MotorForm
                  initial={m}
                  onSave={async (data) => { await updateMotor(m.id, data); setEditingId(null); }}
                  onCancel={() => setEditingId(null)}
                />
              </div>
            ) : (
              <div key={m.id} className="px-4 pb-1.5 pt-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 break-all font-medium text-ink">{m.modelNumber || 'No model number'}</span>
                  <span className="shrink-0 text-ink">{motorPower(m, u)}</span>
                </div>
                <p className="mt-0.5 text-ink-soft">{[m.manufacturer, `${m.speedRpm} rpm`, m.voltage, m.frame && `frame ${m.frame}`, m.enclosure].filter(Boolean).join(', ')}</p>
                <div className="flex items-center gap-5">
                  <span className="mr-auto text-xs text-ink-muted"><Facts items={listings(m)} /></span>
                  {actions(m)}
                </div>
              </div>
            )
          ))}
        </div>
        <div className="card hidden overflow-x-auto md:block">
          <table className={TABLE}>
            <thead>
              <tr className={HEAD}>
                <th>Model</th>
                <th>Manufacturer</th>
                <th className="text-right">Power</th>
                <th className="text-right">Speed</th>
                <th className="text-right">Voltage</th>
                <th>Frame</th>
                <th>Enclosure</th>
                <th>Efficiency</th>
                {!simple && <th className="text-right">Full load</th>}
                <th>Listed for</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(m => (
                editingId === m.id ? (
                  <tr key={m.id}>
                    <td colSpan={11} className="p-3 pb-0">
                      <div className="whitespace-normal max-lg:sticky max-lg:left-0 max-lg:w-[calc(100vw-4.5rem)]">
                      <MotorForm
                        initial={m}
                        onSave={async (data) => { await updateMotor(m.id, data); setEditingId(null); }}
                        onCancel={() => setEditingId(null)}
                      />
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr key={m.id} className={ROW}>
                    <td className="whitespace-nowrap font-medium text-ink">{m.modelNumber || '-'}</td>
                    <td className="text-ink-soft">{m.manufacturer || '-'}</td>
                    <td className="whitespace-nowrap text-right text-ink">{motorPower(m, u)}</td>
                    <td className="whitespace-nowrap text-right text-ink-soft">{m.speedRpm} rpm</td>
                    <td className="text-right text-ink-soft">{m.voltage}</td>
                    <td className="text-ink-soft">{m.frame}</td>
                    <td className="text-ink-soft">{m.enclosure}</td>
                    <td className="whitespace-nowrap text-ink-soft">{[m.efficiencyClass, m.fullLoadEfficiency != null ? `${Number(m.fullLoadEfficiency)}%` : null].filter(Boolean).join(', ') || '-'}</td>
                    {!simple && <td className="whitespace-nowrap text-right text-ink-soft">{m.fullLoadAmps != null ? `${Number(m.fullLoadAmps)} A` : '-'}</td>}
                    <td className="text-ink-soft"><Facts items={listings(m)} /></td>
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
    <FormPanel title={initial ? 'Edit motor' : 'New motor'}>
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
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
        <Check label="Inverter duty (VFD)" checked={isInverterDuty} onChange={setIsInverterDuty} />
        <Check label="UL Listed" checked={ulListed} onChange={setUlListed} />
        <Check label="FM Approved" checked={fmApproved} onChange={setFmApproved} />
        <Check label="Domestic manufactured" checked={domesticManufactured} onChange={setDomesticManufactured} />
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
