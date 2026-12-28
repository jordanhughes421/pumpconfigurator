import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { apiGet, apiPost, apiPut } from '../lib/api';
import { useAuth, useAuthStore } from '../lib/auth';
import { confirmDialog } from './ConfirmDialog';

const field = 'w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500';
const primary = 'px-3 py-2 bg-blue-600 text-white text-sm rounded hover:bg-blue-500 disabled:opacity-50';
const plain = 'px-3 py-2 bg-zinc-800 text-zinc-200 text-sm rounded hover:bg-zinc-700';
const message = (err: unknown) => (err instanceof Error && err.message ? err.message : 'That did not work. Try again.');

/** The field for a code; phones offer the one from the app or a password manager. */
export function CodeField({ value, onChange, label = 'Code from your app' }: { value: string; onChange: (v: string) => void; label?: string }) {
  return (
    <label className="block text-xs text-zinc-400">{label}
      <input autoFocus required autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} maxLength={20} value={value} onChange={e => onChange(e.target.value)}
        className={`${field} mt-1 font-mono tracking-widest`} />
    </label>
  );
}

/** A form that shows what went wrong and cannot be sent twice. */
function Step({ action, onSend, onCancel, children }: { action: string; onSend: () => Promise<void>; onCancel?: () => void; children: ReactNode }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try { await onSend(); } catch (err) { setError(message(err)); }
    setBusy(false);
  };
  return (
    <form data-no-guard onSubmit={submit} className="mt-3 max-w-sm space-y-3">
      {children}
      {error && <p className="text-xs text-amber-400" role="alert">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={primary}>{action}</button>
        {onCancel && <button type="button" onClick={onCancel} className="px-2 text-sm text-zinc-400 hover:text-zinc-200">Cancel</button>}
      </div>
    </form>
  );
}

const PasswordField = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <label className="block text-xs text-zinc-400">Your password
    <input required type="password" autoComplete="current-password" maxLength={200} value={value} onChange={e => onChange(e.target.value)} className={`${field} mt-1`} />
  </label>
);

/** The QR code, drawn in the browser so that the secret goes nowhere else. */
function QrCode({ text }: { text: string }) {
  const [svg, setSvg] = useState<{ size: number; path: string } | null>(null);
  useEffect(() => {
    let current = true;
    void import('qrcode-generator').then(({ default: qrcode }) => {
      const qr = qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      const size = qr.getModuleCount();
      let path = '';
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (qr.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
      if (current) setSvg({ size, path });
    }).catch(() => { /* the key below does the same */ });
    return () => { current = false; };
  }, [text]);
  if (!svg) return <div className="h-44 w-44 rounded bg-white" aria-hidden="true" />;
  return (
    <svg role="img" aria-label="QR code for your authenticator app" viewBox={`-3 -3 ${svg.size + 6} ${svg.size + 6}`} className="h-44 w-44 rounded bg-white" shapeRendering="crispEdges">
      <path d={svg.path} fill="#000" />
    </svg>
  );
}

function BackupCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-3 max-w-sm" role="status">
      <p className="text-sm text-zinc-300">Save these backup codes somewhere safe, such as a password manager. Each one signs you in once if you do not have your phone. They are shown only now.</p>
      <ul aria-label="Backup codes" className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 rounded border border-zinc-700 p-3 font-mono text-sm text-zinc-100">
        {codes.map(c => <li key={c}>{c}</li>)}
      </ul>
      <div className="mt-3 flex gap-2">
        <button type="button" className={plain} onClick={() => { void navigator.clipboard?.writeText(codes.join('\n')).then(() => setCopied(true)).catch(() => {}); }}>{copied ? 'Copied' : 'Copy'}</button>
        <button type="button" className={primary} onClick={onDone}>I have saved them</button>
      </div>
    </div>
  );
}

/** Password, then the QR code and a first code, then the backup codes. */
export function TwoStepSetup({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [app, setApp] = useState<{ secret: string; address: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  if (codes) return <BackupCodes codes={codes} onDone={onDone} />;
  if (!app) {
    return (
      <Step key="password" action="Continue" onCancel={onCancel} onSend={async () => setApp(await apiPost('/api/auth/two-step/start', { password }))}>
        <PasswordField value={password} onChange={setPassword} />
      </Step>
    );
  }
  return (
    <Step key="code" action="Turn on" onCancel={onCancel} onSend={async () => setCodes((await apiPost<{ codes: string[] }>('/api/auth/two-step/confirm', { code })).codes)}>
      <p className="text-sm text-zinc-300">Scan this with an authenticator app, such as Google Authenticator, Microsoft Authenticator or 1Password.</p>
      <QrCode text={app.address} />
      <p className="text-sm text-zinc-400">
        On this phone? <a href={app.address} className="text-blue-400 hover:text-blue-300">Open it in your authenticator app</a>, or type this key into the app:
        <span className="mt-1 block break-all font-mono text-xs text-zinc-200">{app.secret.replace(/(.{4})(?=.)/g, '$1 ')}</span>
      </p>
      <CodeField value={code} onChange={setCode} label="6-digit code the app shows" />
    </Step>
  );
}

/** Settings section: the signed-in person's own two-step sign-in, and for an admin whether everyone must use it. */
export function TwoStepPanel() {
  const { user } = useAuth();
  const load = useAuthStore(s => s.load);
  const [state, setState] = useState<{ on_since: string | null; codes_left: number } | null>(null);
  const [doing, setDoing] = useState<'setup' | 'codes' | 'off' | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const read = useCallback(() => { apiGet<{ on_since: string | null; codes_left: number }>('/api/auth/two-step').then(setState).catch(err => setError(message(err))); }, []);
  const id = user?.id;
  useEffect(() => { if (id) read(); }, [id, read]);
  if (!user) return null;

  const close = () => { setDoing(null); setPassword(''); setCode(''); setCodes(null); };
  const finish = () => { close(); read(); void load(); };
  const required = user.company.two_step_required;
  const setRequired = async (next: boolean) => {
    if (next && !(await confirmDialog(`Require two-step sign-in for everyone at ${user.company.name}? People who do not use it yet are asked to set it up before they can go on.`, 'Require it'))) return;
    setError('');
    try { await apiPut('/api/auth/two-step/required', { required: next }); await load(); } catch (err) { setError(message(err)); }
  };

  return (
    <section id="two-step" ref={el => { if (el && window.location.hash === '#two-step' && !state) el.scrollIntoView({ block: 'start' }); }} className="mt-8 border-t border-zinc-800 pt-6">
      <h3 className="text-sm font-medium text-zinc-200">Two-step sign-in</h3>
      <p className="mt-0.5 text-xs text-zinc-500">
        After your password you type a code from an app on your phone, so a stolen password alone does not open your account.
      </p>
      {doing === 'setup' ? <TwoStepSetup onDone={finish} onCancel={close} />
        : codes ? <BackupCodes codes={codes} onDone={finish} />
        : doing ? (
          <Step key={doing} action={doing === 'off' ? 'Turn off' : 'Make new codes'} onCancel={close} onSend={async () => {
            if (doing === 'codes') setCodes((await apiPost<{ codes: string[] }>('/api/auth/two-step/codes', { password, code })).codes);
            else { await apiPost('/api/auth/two-step/off', { password, code }); finish(); }
          }}>
            {doing === 'codes' && <p className="text-sm text-zinc-300">Your old backup codes stop working.</p>}
            <PasswordField value={password} onChange={setPassword} />
            <CodeField value={code} onChange={setCode} />
          </Step>
        ) : user.two_step ? (
          <>
            <p className="mt-3 text-sm text-zinc-300">
              On{state?.on_since ? ` since ${new Date(state.on_since).toLocaleDateString()}` : ''}.
              {state && <span className={state.codes_left <= 2 ? 'text-amber-400' : 'text-zinc-400'}> {state.codes_left} backup {state.codes_left === 1 ? 'code' : 'codes'} left.</span>}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={plain} onClick={() => setDoing('codes')}>New backup codes</button>
              {!required && <button type="button" className={plain} onClick={() => setDoing('off')}>Turn off</button>}
            </div>
          </>
        ) : <button type="button" className={`mt-3 ${primary}`} onClick={() => setDoing('setup')}>Set up two-step sign-in</button>}
      {user.role === 'admin' ? (
        <label className="mt-4 flex items-start gap-2 text-sm text-zinc-300">
          <input type="checkbox" checked={required} disabled={!user.two_step && !required} onChange={e => void setRequired(e.target.checked)} className="mt-0.5" />
          <span>Require it for everyone at {user.company.name}
            {!user.two_step && !required && <span className="block text-xs text-zinc-500">Set it up for yourself first.</span>}
          </span>
        </label>
      ) : required && <p className="mt-3 text-xs text-zinc-500">Your company requires it.</p>}
      {error && <p className="mt-2 text-xs text-amber-400" role="alert">{error}</p>}
    </section>
  );
}
