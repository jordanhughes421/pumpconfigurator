import { useState, type FormEvent } from 'react';
import { useConfigurationStore, type ConfigurationData } from '../stores/configurationStore';
import { useUnits } from '../lib/units';
import { UnitInput } from './UnitInput';

/**
 * The duty of a pump in the configurator's header, and the form that changes it. A new
 * flow or head clears the trim and speed, so the Hydraulic step trims the impeller for
 * the new duty as it does for a new pump (`onSaved` opens that step).
 */
export function DutyPoint({ config, startOpen = false, onSaved }: { config: ConfigurationData; startOpen?: boolean; onSaved: () => void }) {
  const u = useUnits();
  const [open, setOpen] = useState(startOpen);
  const npsha = Number(config.npshaM);
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        title="Change the duty point"
        onClick={() => setOpen(o => !o)}
        className="text-left text-zinc-200 hover:underline decoration-dotted decoration-zinc-500 underline-offset-4"
      >
        {u.fmt(Number(config.dutyFlowM3h), 'flow')} at {u.fmt(Number(config.dutyHeadM), 'head')}
        <span className="text-zinc-400">, {npsha > 0 ? `NPSH available ${u.fmt(npsha, 'head')}` : 'NPSH available not given'}</span>
      </button>
      {open && <DutyForm config={config} onClose={() => setOpen(false)} onSaved={onSaved} />}
    </>
  );
}

function DutyForm({ config, onClose, onSaved }: { config: ConfigurationData; onClose: () => void; onSaved: () => void }) {
  const updateConfiguration = useConfigurationStore(s => s.updateConfiguration);
  const saved = { flow: String(Number(config.dutyFlowM3h)), head: String(Number(config.dutyHeadM)), npsha: Number(config.npshaM) > 0 ? String(Number(config.npshaM)) : '' };
  const [flow, setFlow] = useState(saved.flow);
  const [head, setHead] = useState(saved.head);
  const [npsha, setNpsha] = useState(saved.npsha);
  const [busy, setBusy] = useState(false);
  const valid = Number(flow) > 0 && Number(head) > 0 && Number(npsha) >= 0;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || busy) return;
    const moved = Number(flow) !== Number(saved.flow) || Number(head) !== Number(saved.head);
    if (!moved && Number(npsha) === Number(saved.npsha)) { onClose(); return; }
    setBusy(true);
    await updateConfiguration(config.id, {
      duty_flow_m3h: Number(flow), duty_head_m: Number(head), npsha_m: Number(npsha),
      ...(moved ? { impeller_trim_mm: null, speed_rpm: null } : {}),
    });
    setBusy(false);
    // A refused save is reported by the app-wide notice; keep what was typed
    if (useConfigurationStore.getState().error) return;
    onClose();
    if (moved) onSaved();
  };

  return (
    <form onSubmit={submit} aria-label="Duty point" className="anim-rise mt-2 max-w-xl rounded-lg border border-zinc-700 bg-zinc-900 p-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <UnitInput label="Flow" q="flow" value={flow} onChange={setFlow} required />
        <UnitInput label="Head" q="head" value={head} onChange={setHead} required />
        <UnitInput label="NPSH available" q="head" value={npsha} onChange={setNpsha} />
      </div>
      <p className="mt-2 text-xs text-zinc-500">A new flow or head trims the impeller again at the catalog speed. Check the motor afterwards.</p>
      <div className="mt-3 flex gap-2">
        <button type="submit" disabled={!valid || busy} className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-500 disabled:opacity-50">
          {busy ? 'Saving\u2026' : 'Save duty point'}
        </button>
        <button type="button" onClick={onClose} className="rounded bg-zinc-800 px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-700">Cancel</button>
      </div>
    </form>
  );
}
