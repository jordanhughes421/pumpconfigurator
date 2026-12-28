import { Loading } from '../Loading';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCatalogStore } from '../../stores/catalogStore';
import type { CatalogMotor } from '../../stores/catalogStore';
import { confirmDialog } from '../ConfirmDialog';
import { useUnits, type UnitFormat } from '../../lib/units';
import { count } from '../../lib/labels';
import { Input, Select } from './fields';

/** Nameplate power in the selected system first, the other in brackets when known. */
function motorPower(m: CatalogMotor, u: UnitFormat): string {
  const kw = `${Number(m.powerKw)} kW`;
  const hp = m.powerHp ? `${Number(m.powerHp)} hp` : null;
  if (u.system === 'us') return hp ? `${hp} (${kw})` : u.fmt(Number(m.powerKw), 'power', 0);
  return hp ? `${kw} (${hp})` : kw;
}

export function MotorsPanel() {
  const u = useUnits();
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

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-ink-muted">{count(filtered.length, 'motor')}</p>
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search motors..."
            className="px-3 py-1.5 bg-white border border-line-strong rounded text-sm text-ink focus:outline-none focus:border-brand w-full sm:w-64"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/catalog?tab=import" state={{ importKind: 'motors' }} className="px-3 py-1.5 bg-tone text-ink-soft text-sm rounded hover:text-ink">
            Import from Excel
          </Link>
          <button onClick={() => setShowCreate(true)} className="px-3 py-1.5 bg-brand text-white text-sm rounded hover:bg-brand-dark">
            New motor
          </button>
        </div>
      </div>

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
        <div className="md:hidden space-y-2">
          {filtered.map(m => (
            editingId === m.id ? (
              <MotorForm
                key={m.id}
                initial={m}
                onSave={async (data) => { await updateMotor(m.id, data); setEditingId(null); }}
                onCancel={() => setEditingId(null)}
              />
            ) : (
              <div key={m.id} className="border border-line rounded-lg bg-white p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="tabular-nums text-sm text-ink break-all">{m.modelNumber || '-'}</div>
                    <div className="text-xs text-ink-muted">{m.manufacturer || '-'}</div>
                  </div>
                  <div className="shrink-0 text-right text-sm text-ink-soft">
                    {motorPower(m, u)}
                    {m.powerHp ? <div className="text-xs text-ink-muted">{Number(m.powerHp)} HP</div> : null}
                  </div>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
                  <span>{m.speedRpm} RPM</span>
                  {m.voltage && <span>{m.voltage}</span>}
                  {m.frame && <span><span className="text-ink-muted">Frame</span> {m.frame}</span>}
                  {m.enclosure && <span>{m.enclosure}</span>}
                </div>
                <div className="mt-2.5 flex items-center gap-2">
                  <div className="flex gap-1 mr-auto">
                    {m.ulListed && <span className="px-1 py-0.5 text-xs bg-tone text-ink-muted rounded">UL</span>}
                    {m.fmApproved && <span className="px-1 py-0.5 text-xs bg-tone text-ink-muted rounded">FM</span>}
                    {m.isInverterDuty && <span className="px-1 py-0.5 text-xs bg-tone text-ink-muted rounded">VFD</span>}
                    {m.domesticManufactured && <span className="px-1 py-0.5 text-xs bg-tone text-ink-muted rounded">DOM</span>}
                  </div>
                  <button onClick={() => setEditingId(m.id)} className="px-2.5 py-1.5 text-xs bg-tone rounded text-ink-soft">Edit</button>
                  <button onClick={async () => { if (await confirmDialog('Delete this motor?')) await deleteMotor(m.id); }} className="px-2.5 py-1.5 text-xs bg-tone rounded text-bad">Delete</button>
                </div>
              </div>
            )
          ))}
        </div>
        <div className="hidden md:block overflow-x-auto">
          <div className="overflow-x-auto"><table className="max-lg:whitespace-nowrap w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-ink-muted border-b border-line">
                <th className="pb-2 pr-4">Manufacturer</th>
                <th className="pb-2 pr-4">Model</th>
                <th className="pb-2 pr-4">Power</th>
                <th className="pb-2 pr-4">Speed</th>
                <th className="pb-2 pr-4">Voltage</th>
                <th className="pb-2 pr-4">Frame</th>
                <th className="pb-2 pr-4">Enclosure</th>
                <th className="pb-2 pr-4">Efficiency</th>
                <th className="pb-2 pr-4">Full load</th>
                <th className="pb-2 pr-4">Flags</th>
                <th className="pb-2"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(m => (
                editingId === m.id ? (
                  <tr key={m.id}>
                    <td colSpan={11} className="py-2">
                      <div className="whitespace-normal max-lg:sticky max-lg:left-0 max-lg:w-[calc(100vw-1.5rem)] sm:max-lg:w-[calc(100vw-3rem)]">
                      <MotorForm
                        initial={m}
                        onSave={async (data) => { await updateMotor(m.id, data); setEditingId(null); }}
                        onCancel={() => setEditingId(null)}
                      />
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr key={m.id} className="border-b border-line hover:bg-tone/30">
                    <td className="py-2 pr-4 text-ink-soft">{m.manufacturer || '-'}</td>
                    <td className="py-2 pr-4 tabular-nums text-ink">{m.modelNumber || '-'}</td>
                    <td className="py-2 pr-4 text-ink-soft">{motorPower(m, u)}</td>
                    <td className="py-2 pr-4 text-ink-muted">{m.speedRpm} RPM</td>
                    <td className="py-2 pr-4 text-ink-muted">{m.voltage}</td>
                    <td className="py-2 pr-4 text-ink-muted">{m.frame}</td>
                    <td className="py-2 pr-4 text-ink-muted">{m.enclosure}</td>
                    <td className="py-2 pr-4 text-ink-muted">{[m.efficiencyClass, m.fullLoadEfficiency != null ? `${Number(m.fullLoadEfficiency)}%` : null].filter(Boolean).join(', ') || '-'}</td>
                    <td className="py-2 pr-4 text-ink-muted">{m.fullLoadAmps != null ? `${Number(m.fullLoadAmps)} A` : '-'}</td>
                    <td className="py-2 pr-4">
                      <div className="flex gap-1">
                        {m.ulListed && <span className="px-1 py-0.5 text-xs bg-tone text-ink-muted rounded">UL</span>}
                        {m.fmApproved && <span className="px-1 py-0.5 text-xs bg-tone text-ink-muted rounded">FM</span>}
                        {m.isInverterDuty && <span className="px-1 py-0.5 text-xs bg-tone text-ink-muted rounded">VFD</span>}
                        {m.domesticManufactured && <span className="px-1 py-0.5 text-xs bg-tone text-ink-muted rounded">DOM</span>}
                      </div>
                    </td>
                    <td className="py-2 text-right">
                      <div className="flex gap-2 justify-end">
                        <button onClick={() => setEditingId(m.id)} className="px-2 py-1 text-xs text-ink-muted hover:text-ink-soft bg-tone rounded">Edit</button>
                        <button onClick={async () => { if (await confirmDialog('Delete this motor?')) await deleteMotor(m.id); }} className="px-2 py-1 text-xs text-bad hover:text-bad bg-tone rounded">Delete</button>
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
    <div data-guard className="mb-4 p-4 border border-line-strong rounded-lg bg-white space-y-3">
      <h4 className="text-sm font-medium text-ink-soft">{initial ? 'Edit' : 'New'} Motor</h4>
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
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-xs text-ink-muted">
          <input type="checkbox" checked={isInverterDuty} onChange={e => setIsInverterDuty(e.target.checked)} className="rounded bg-white border-line-strong" />
          Inverter duty (VFD)
        </label>
        <label className="flex items-center gap-2 text-xs text-ink-muted">
          <input type="checkbox" checked={ulListed} onChange={e => setUlListed(e.target.checked)} className="rounded bg-white border-line-strong" />
          UL Listed
        </label>
        <label className="flex items-center gap-2 text-xs text-ink-muted">
          <input type="checkbox" checked={fmApproved} onChange={e => setFmApproved(e.target.checked)} className="rounded bg-white border-line-strong" />
          FM Approved
        </label>
        <label className="flex items-center gap-2 text-xs text-ink-muted">
          <input type="checkbox" checked={domesticManufactured} onChange={e => setDomesticManufactured(e.target.checked)} className="rounded bg-white border-line-strong" />
          Domestic manufactured
        </label>
      </div>
      <div className="flex gap-2">
        <button onClick={handleSubmit} disabled={saving} className="px-3 py-1.5 bg-brand text-white text-sm rounded hover:bg-brand-dark disabled:opacity-50">
          {saving ? 'Saving...' : 'Save'}
        </button>
        <button onClick={onCancel} className="px-3 py-1.5 bg-tone text-ink-soft text-sm rounded hover:bg-tone-strong">Cancel</button>
      </div>
    </div>
  );
}

// ============================================================================
// SHARED FORM PRIMITIVES
// ============================================================================
// COMPONENTS PANEL
// ============================================================================
