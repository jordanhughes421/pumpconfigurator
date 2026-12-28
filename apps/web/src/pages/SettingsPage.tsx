import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCompanyStore } from '../stores/companyStore';
import { SheetBrand } from '../components/SheetBrand';
import { TwoStepPanel } from '../components/TwoStep';
import { UsersPanel } from '../components/UsersPanel';
import { ErrorsPanel } from '../components/ErrorsPanel';
import { SettingsSection } from '../components/catalog/SettingsSection';
import { useDocumentTitle } from '../lib/useDocumentTitle';

/** Longest side of the stored logo in pixels: sharp in print at the size it is shown, small to store. */
const MAX_SIDE = 640;

/** Shrinks a picture to a PNG data URL. SVG files are kept as they are, since they scale without loss. */
async function toLogoDataUrl(file: File): Promise<string> {
  const raw = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('The file could not be read.'));
    reader.readAsDataURL(file);
  });
  if (file.type === 'image/svg+xml') return raw;
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('That file is not a picture this browser can open.'));
    el.src = raw;
  });
  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

export function SettingsPage() {
  const { company, loaded, load, save } = useCompanyStore();
  useDocumentTitle('Settings');
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setName(company?.name ?? ''); setContact(company?.contactLine ?? ''); }, [company?.name, company?.contactLine]);

  const run = async (work: () => Promise<void>) => {
    setError(''); setBusy(true);
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : 'That did not save. Try again.'); } finally { setBusy(false); }
  };
  const onFile = (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) { setError('Choose a PNG, JPEG, WebP or SVG file.'); return; }
    run(async () => { await save({ logo_data_url: await toLogoDataUrl(file) }); });
  };
  // Text fields save when you leave them, like the rest of the app.
  const saveText = (key: 'name' | 'contact_line', value: string, current: string | null | undefined) => {
    if (value.trim() !== (current ?? '')) run(() => save({ [key]: value }));
  };

  return (
    <div className="max-w-4xl">
      <h1 className="mb-6 text-2xl font-bold text-ink">Settings</h1>

      <SettingsSection title="Your company" note="Printed at the top of every data sheet, bill of materials, pump schedule and life cycle cost sheet.">
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="field-label">Company name</span>
              <input value={name} onChange={e => setName(e.target.value)} onBlur={() => saveText('name', name, company?.name)} maxLength={200} className="field" />
            </label>
            <label className="block">
              <span className="field-label">Contact line</span>
              <input value={contact} onChange={e => setContact(e.target.value)} onBlur={() => saveText('contact_line', contact, company?.contactLine)}
                maxLength={300} placeholder="Address, phone, email or website" className="field" />
            </label>
          </div>

          <div>
            <h3 className="field-label">Company logo</h3>
            <div className="flex flex-wrap items-center gap-4">
              {company?.logoDataUrl && (
                <div className="flex h-20 w-56 items-center justify-center rounded border border-line bg-white p-2">
                  <img src={company.logoDataUrl} alt="Current logo" className="max-h-full max-w-full object-contain" />
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" aria-label="Logo file"
                  onChange={e => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
                <button type="button" disabled={busy || !loaded} onClick={() => fileRef.current?.click()} className="btn">
                  {company?.logoDataUrl ? 'Replace logo' : 'Upload logo'}
                </button>
                {company?.logoDataUrl && (
                  <button type="button" disabled={busy} onClick={() => run(() => save({ logo_data_url: null }))} className="btn">
                    Remove
                  </button>
                )}
              </div>
            </div>
            <p className="mt-2 text-xs text-ink-muted">PNG, JPEG, WebP or SVG. A wide logo on a white or clear background prints best.</p>
          </div>
          {error && <p className="text-sm text-warn" role="alert">{error}</p>}

          <div>
            <h3 className="field-label">How it prints</h3>
            <div className="border border-line bg-white p-5 text-ink sm:p-8">
              <SheetBrand />
              {!company?.logoDataUrl && !company?.name && !company?.contactLine && (
                <p className="mb-3 border-b border-line pb-3 text-xs text-ink-muted">Nothing set yet, so sheets print without a company block.</p>
              )}
              <div className="flex items-start justify-between gap-3 border-b-2 border-ink pb-3">
                <div>
                  <p className="text-xs text-ink-muted">Pump data sheet</p>
                  <p className="text-xl font-semibold">Pump model</p>
                  <p className="text-xs text-ink-muted">Family, size, type</p>
                </div>
                <div className="text-right text-xs text-ink-muted">Project, tag, service, date</div>
              </div>
            </div>
            <p className="mt-2 text-xs text-ink-muted">
              Open a pump's <Link to="/" className="link">data sheet</Link> from its project to see the whole page.
            </p>
          </div>
        </div>
      </SettingsSection>

      <TwoStepPanel />
      <UsersPanel />
      <ErrorsPanel />
    </div>
  );
}
