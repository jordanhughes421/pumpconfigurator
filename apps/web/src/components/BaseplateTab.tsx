import { Loading } from './Loading';
import { useEffect, useState } from 'react';
import { humanize } from '../lib/labels';
import { useSalesView } from '../stores/viewModeStore';
import { Fold } from './Fold';
import { apiGet } from '../lib/api';
import { useConfigurationStore, type ConfigurationData } from '../stores/configurationStore';
import type { CertificationCode } from '@magnum-opus/shared';

interface BaseplatePreset {
  id: string;
  type: string;
  material: string;
  hasDripRim: boolean;
  hasDrain: boolean;
  groutType: string | null;
  domesticManufactured: boolean;
  description: string | null;
}

const FRAME_TYPES = [
  { value: 'bent_plate', label: 'Bent Plate', hint: 'Formed steel plate. The economical standard for small and mid-size pumps.' },
  { value: 'c_channel', label: 'C-Channel', hint: 'Welded channel frame. Stiffer than bent plate for larger motors.' },
  { value: 'i_beam', label: 'I-Beam / W-Beam', hint: 'Heavy structural frame for large or high-power sets.' },
  { value: 'cast', label: 'Cast (one-piece)', hint: 'One-piece casting. Good damping, usually with a drip rim.' },
  { value: 'soleplate', label: 'Soleplate', hint: 'Separate plates under pump and driver, grouted into the foundation.' },
  { value: 'spring_mounted', label: 'Spring-Isolated', hint: 'Sits on springs to keep vibration out of the structure. Not grouted.' },
];

const GROUT_HINTS: Record<string, string> = {
  none: 'No grout. Typical for spring-isolated or skid-mounted sets.',
  cementitious: 'Standard grout for general service.',
  epoxy: 'Higher strength and chemical resistance. Usual for API 610 and critical service.',
};

const MATERIALS = [
  { value: 'Carbon Steel', label: 'Carbon Steel' },
  { value: 'Gray Cast Iron', label: 'Gray Cast Iron' },
  { value: '304 Stainless Steel', label: '304 Stainless Steel' },
  { value: '316 Stainless Steel', label: '316 Stainless Steel' },
  { value: 'Duplex Stainless Steel', label: 'Duplex Stainless Steel' },
  { value: 'Fiberglass (FRP)', label: 'Fiberglass (FRP)' },
];

const GROUT_TYPES = [
  { value: 'none', label: 'None' },
  { value: 'cementitious', label: 'Cementitious' },
  { value: 'epoxy', label: 'Epoxy' },
];

interface Props {
  config: ConfigurationData;
  certs: CertificationCode[];
}

export function BaseplateTab({ config, certs }: Props) {
  const [presets, setPresets] = useState<BaseplatePreset[]>([]);
  const [loadingPresets, setLoadingPresets] = useState(true);
  const { updateConfiguration } = useConfigurationStore();

  const simple = useSalesView();

  // Local form state
  const [frameType, setFrameType] = useState(config.baseplateFrameType || '');
  const [material, setMaterial] = useState(config.baseplateMaterial || '');
  const [hasDripRim, setHasDripRim] = useState(config.baseplateHasDripRim);
  const [hasDrain, setHasDrain] = useState(config.baseplateHasDrain);
  const [groutType, setGroutType] = useState(config.baseplateGroutType || 'none');
  const [domestic, setDomestic] = useState(config.baseplateDomestic);

  useEffect(() => {
    const params = new URLSearchParams();
    params.set('modelId', config.pumpSize.model.id);
    if (certs.length > 0) params.set('certs', certs.join(','));
    // Only the answer for the current certifications is shown
    let live = true;
    apiGet<BaseplatePreset[]>(`/api/baseplates/options?${params}`)
      .then(p => { if (live) setPresets(p); })
      .catch(() => { if (live) setPresets([]); })
      .finally(() => { if (live) setLoadingPresets(false); });
    return () => { live = false; };
  }, [config.pumpSize.model.id, certs]);

  const save = (updates: Record<string, unknown>) => {
    updateConfiguration(config.id, updates);
  };

  const applyPreset = (preset: BaseplatePreset) => {
    const ft = preset.type === 'cast_iron' ? 'cast'
      : preset.type === 'fabricated_steel' ? 'bent_plate'
      : preset.type === 'ss_fabricated' ? 'bent_plate'
      : preset.type === 'spring_mounted' ? 'spring_mounted'
      : preset.type === 'soleplate' ? 'soleplate'
      : 'bent_plate';
    setFrameType(ft);
    setMaterial(preset.material);
    setHasDripRim(preset.hasDripRim);
    setHasDrain(preset.hasDrain);
    setGroutType(preset.groutType || 'none');
    setDomestic(preset.domesticManufactured);
    save({
      baseplate_id: preset.id,
      baseplate_frame_type: ft,
      baseplate_material: preset.material,
      baseplate_has_drip_rim: preset.hasDripRim,
      baseplate_has_drain: preset.hasDrain,
      baseplate_grout_type: preset.groutType || 'none',
      baseplate_domestic: preset.domesticManufactured,
    });
  };

  const requiresBABA = certs.includes('BABA' as CertificationCode);
  const activePreset = presets.find(p => p.id === config.baseplateId);
  const customised = !!activePreset && (
    activePreset.material !== material
    || activePreset.hasDripRim !== hasDripRim
    || activePreset.hasDrain !== hasDrain
    || (activePreset.groutType || 'none') !== groutType
    || activePreset.domesticManufactured !== domestic
  );

  return (
    <div className="max-w-3xl space-y-6">
      {/* Presets */}
      <section>
        <h3 className="text-sm font-medium text-zinc-300">Start from a standard baseplate</h3>
        <p className="text-xs text-zinc-500 mt-0.5 mb-3">
          Pick the closest one. You can adjust the details afterwards.
        </p>
        {loadingPresets ? (
          <Loading blocks={0}>Loading...</Loading>
        ) : presets.length === 0 ? (
          <p className="text-xs text-amber-400">
            No standard baseplate meets the selected certifications. Fill in the details below by hand.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {presets.map(p => {
              const selected = config.baseplateId === p.id;
              const features = [
                p.hasDripRim && 'drip rim',
                p.hasDrain && 'drain',
                p.groutType && p.groutType !== 'none' && `${p.groutType} grout`,
                p.domesticManufactured && 'domestic',
              ].filter(Boolean).join(' · ');
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => applyPreset(p)}
                  className={`text-left p-3 rounded-lg border ${
                    selected
                      ? 'border-blue-600 bg-blue-900/30'
                      : 'border-zinc-700 bg-zinc-900 hover:border-zinc-500'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className={`text-sm font-medium ${selected ? 'text-blue-200' : 'text-zinc-100'}`}>
                      {humanize(p.type)}
                    </span>
                    {selected && (
                      <span className="anim-rise text-[10px] uppercase tracking-wide text-blue-300">
                        {customised ? 'Selected, adjusted' : 'Selected'}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-zinc-400 mt-0.5">{p.material}{features && ` · ${features}`}</div>
                  {p.description && <div className="text-xs text-zinc-500 mt-1">{p.description}</div>}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Configuration form */}
      <Fold
        title="Adjust the details"
        note={frameType ? [FRAME_TYPES.find(f => f.value === frameType)?.label, material].filter(Boolean).join(', ') : 'Frame, material, grout, drip rim and drain'}
        open={!loadingPresets && presets.length === 0 ? true : undefined}
      >
      <div className="space-y-4">

        {/* Frame Type */}
        <Field label="Frame construction" hint={FRAME_TYPES.find(f => f.value === frameType)?.hint}>
          <select
            value={frameType}
            onChange={e => { setFrameType(e.target.value); save({ baseplate_frame_type: e.target.value }); }}
            className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500"
          >
            <option value="">-- Select frame type --</option>
            {FRAME_TYPES.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
          </select>
        </Field>

        {/* Material */}
        <Field label="Material">
          <select
            value={material}
            onChange={e => { setMaterial(e.target.value); save({ baseplate_material: e.target.value }); }}
            className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500"
          >
            <option value="">-- Select material --</option>
            {MATERIALS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </Field>

        {/* Grout Type */}
        <Field label="Grout type" hint={GROUT_HINTS[groutType]}>
          <select
            value={groutType}
            onChange={e => { setGroutType(e.target.value); save({ baseplate_grout_type: e.target.value }); }}
            className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500"
          >
            {GROUT_TYPES.map(g => <option key={g.value} value={g.value}>{g.label}</option>)}
          </select>
        </Field>

        {/* Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Toggle
            label="Drip rim"
            checked={hasDripRim}
            onChange={v => { setHasDripRim(v); save({ baseplate_has_drip_rim: v }); }}
          />
          <Toggle
            label="Drain port"
            checked={hasDrain}
            onChange={v => { setHasDrain(v); save({ baseplate_has_drain: v }); }}
          />
          <Toggle
            label="Domestic manufactured"
            checked={domestic}
            onChange={v => { setDomestic(v); save({ baseplate_domestic: v }); }}
            warn={requiresBABA && !domestic}
            warnText="BABA requires a domestically made baseplate"
          />
        </div>
      </div>
      </Fold>

      {/* Summary */}
      {!simple && frameType && (
        <section className="p-4 border border-zinc-800 rounded-lg bg-zinc-900">
          <h3 className="text-sm font-medium text-zinc-300 mb-3">Baseplate summary</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-sm">
            <SummaryRow label="Frame" value={FRAME_TYPES.find(f => f.value === frameType)?.label || frameType} />
            <SummaryRow label="Material" value={material || '--'} />
            <SummaryRow label="Grout" value={GROUT_TYPES.find(g => g.value === groutType)?.label || groutType} />
            <SummaryRow label="Drip rim" value={hasDripRim ? 'Yes' : 'No'} />
            <SummaryRow label="Drain" value={hasDrain ? 'Yes' : 'No'} />
            <SummaryRow label="Domestic" value={domestic ? 'Yes' : 'No'} />
          </div>
        </section>
      )}
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs text-zinc-400 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-xs text-zinc-500 mt-1">{hint}</span>}
    </label>
  );
}

function Toggle({ label, checked, onChange, warn, warnText }: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  warn?: boolean;
  warnText?: string;
}) {
  return (
    <div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="flex items-center gap-2 py-1 text-left rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <span className={`shrink-0 w-9 h-5 rounded-full transition-colors relative ${checked ? 'bg-blue-600' : 'bg-zinc-700'}`}>
          <span className={`block w-3.5 h-3.5 rounded-full bg-white absolute top-[3px] transition-transform ${checked ? 'translate-x-[18px]' : 'translate-x-[3px]'}`} />
        </span>
        <span className="text-sm text-zinc-300">{label}</span>
      </button>
      {warn && warnText && (
        <p className="text-xs text-amber-400 mt-0.5 ml-11">{warnText}</p>
      )}
    </div>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-zinc-500">{label}</span>
      <span className="text-zinc-100 font-mono">{value}</span>
    </div>
  );
}
