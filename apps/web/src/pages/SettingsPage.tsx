import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCompanyStore } from '../stores/companyStore';
import { SheetBrand } from '../components/SheetBrand';
import { TwoStepPanel } from '../components/TwoStep';
import { UsersPanel } from '../components/UsersPanel';
import { ErrorsPanel } from '../components/ErrorsPanel';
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

const inputCls = 'w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500';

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
    <div className="max-w-3xl">
      <h1 className="text-xl font-semibold text-zinc-100">Settings</h1>
      <p className="text-sm text-zinc-400 mt-1 mb-6">
        Your company details appear at the top of every printed document: data sheets, bills of materials, pump schedules and life cycle cost sheets.
      </p>

      <section className="p-4 sm:p-5 border border-zinc-800 rounded-lg bg-zinc-900 space-y-5">
        <div>
          <h3 className="text-sm font-medium text-zinc-200">Company logo</h3>
          <p className="text-xs text-zinc-500 mt-0.5">PNG, JPEG, WebP or SVG. A wide logo on a white or clear background prints best.</p>
          <div className="mt-3 flex flex-wrap items-center gap-4">
            <div className="flex h-20 w-56 items-center justify-center rounded border border-zinc-700 bg-white p-2">
              {company?.logoDataUrl
                ? <img src={company.logoDataUrl} alt="Current logo" className="max-h-full max-w-full object-contain" />
                : <span className="text-xs text-zinc-400">{loaded ? 'No logo yet' : 'Loading...'}</span>}
            </div>
            <div className="flex flex-wrap gap-2">
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" aria-label="Logo file"
                onChange={e => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
              <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="px-3 py-1.5 bg-blue-600 text-white text-sm rounded hover:bg-blue-500 disabled:opacity-50">
                {company?.logoDataUrl ? 'Replace logo' : 'Upload logo'}
              </button>
              {company?.logoDataUrl && (
                <button type="button" disabled={busy} onClick={() => run(() => save({ logo_data_url: null }))} className="px-3 py-1.5 bg-zinc-800 text-zinc-300 text-sm rounded hover:bg-zinc-700 disabled:opacity-50">
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="text-xs text-zinc-400 mb-1 block">Company name</span>
            <input value={name} onChange={e => setName(e.target.value)} onBlur={() => saveText('name', name, company?.name)} maxLength={200} className={inputCls} />
          </label>
          <label className="block">
            <span className="text-xs text-zinc-400 mb-1 block">Contact line</span>
            <input value={contact} onChange={e => setContact(e.target.value)} onBlur={() => saveText('contact_line', contact, company?.contactLine)}
              maxLength={300} placeholder="Address, phone, email or website" className={inputCls} />
          </label>
        </div>
        {error && <p className="text-xs text-amber-400" role="alert">{error}</p>}
      </section>

      <section className="mt-6">
        <h3 className="text-sm font-medium text-zinc-200">How it prints</h3>
        <p className="text-xs text-zinc-500 mt-0.5 mb-3">
          The top of a sheet as a customer sees it. Open a pump's <Link to="/" className="text-blue-400 hover:text-blue-300">data sheet</Link> from its project to see the whole page.
        </p>
        <div className="rounded-lg bg-white p-5 sm:p-8 text-zinc-900">
          <SheetBrand />
          {!company?.logoDataUrl && !company?.name && !company?.contactLine && (
            <p className="text-xs text-zinc-400 pb-3 mb-3 border-b border-zinc-200">Nothing set yet, so sheets print without a company block.</p>
          )}
          <div className="flex items-start justify-between gap-3 border-b-2 border-zinc-900 pb-3">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-zinc-500">Pump data sheet</p>
              <p className="text-xl font-semibold">Pump model</p>
              <p className="text-[13px] text-zinc-600">Family · size · type</p>
            </div>
            <div className="text-right text-[12px] text-zinc-600">Project, tag, service, date</div>
          </div>
        </div>
      </section>

      <TwoStepPanel />
      <UsersPanel />
      <ErrorsPanel />
    </div>
  );
}
