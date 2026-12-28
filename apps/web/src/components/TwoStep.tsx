import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { apiGet, apiPost, apiPut } from '../lib/api';
import { useAuth, useAuthStore } from '../lib/auth';
import { confirmDialog } from './ConfirmDialog';

const field = 'field';
const primary = 'btn btn-primary';
const plain = 'btn';
const message = (err: unknown) => (err instanceof Error && err.message ? err.message : 'That did not work. Try again.');

/** The field for a code; phones offer the one from the app or a password manager. */
export function CodeField({ value, onChange, label = 'Code from your app' }: { value: string; onChange: (v: string) => void; label?: string }) {
  return (
    <label className="block text-xs font-medium text-ink-soft [&_input]:font-normal">{label}
      <input autoFocus required autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} maxLength={20} value={value} onChange={e => onChange(e.target.value)}
        className={`${field} mt-1`} />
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
      {error && <p className="text-xs text-warn" role="alert">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={primary}>{action}</button>
        {onCancel && <button type="button" onClick={onCancel} className="btn">Cancel</button>}
      </div>
    </form>
  );
}

const PasswordField = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <label className="block text-xs font-medium text-ink-soft [&_input]:font-normal">Your password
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
      <p className="text-sm text-ink-soft">Save these backup codes somewhere safe, such as a password manager. Each one signs you in once if you do not have your phone. They are shown only now.</p>
      <ul aria-label="Backup codes" className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 rounded border border-line-strong p-3 tabular-nums text-sm text-ink">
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
      <p className="text-sm text-ink-soft">Scan this with an authenticator app, such as Google Authenticator, Microsoft Authenticator or 1Password.</p>
      <QrCode text={app.address} />
      <p className="text-sm text-ink-muted">
        On this phone? <a href={app.address} className="link">Open it in your authenticator app</a>, or type this key into the app:
        <span className="mt-1 block break-all tabular-nums text-xs text-ink-soft">{app.secret.replace(/(.{4})(?=.)/g, '$1 ')}</span>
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
    <section id="two-step" ref={el => { if (el && window.location.hash === '#two-step' && !state) el.scrollIntoView({ block: 'start' }); }} className="border-t border-line py-8">
      <h2 className="text-lg font-semibold text-ink">Two-step sign-in</h2>
      <p className="mt-1 max-w-2xl text-sm text-ink-soft">
        After your password you type a code from an app on your phone, so a stolen password alone does not open your account.
      </p>
      {doing === 'setup' ? <TwoStepSetup onDone={finish} onCancel={close} />
        : codes ? <BackupCodes codes={codes} onDone={finish} />
        : doing ? (
          <Step key={doing} action={doing === 'off' ? 'Turn off' : 'Make new codes'} onCancel={close} onSend={async () => {
            if (doing === 'codes') setCodes((await apiPost<{ codes: string[] }>('/api/auth/two-step/codes', { password, code })).codes);
            else { await apiPost('/api/auth/two-step/off', { password, code }); finish(); }
          }}>
            {doing === 'codes' && <p className="text-sm text-ink-soft">Your old backup codes stop working.</p>}
            <PasswordField value={password} onChange={setPassword} />
            <CodeField value={code} onChange={setCode} />
          </Step>
        ) : user.two_step ? (
          <>
            <p className="mt-3 text-sm text-ink-soft">
              On{state?.on_since ? ` since ${new Date(state.on_since).toLocaleDateString()}` : ''}.
              {state && <span className={state.codes_left <= 2 ? 'text-warn' : 'text-ink-muted'}> {state.codes_left} backup {state.codes_left === 1 ? 'code' : 'codes'} left.</span>}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={plain} onClick={() => setDoing('codes')}>New backup codes</button>
              {!required && <button type="button" className={plain} onClick={() => setDoing('off')}>Turn off</button>}
            </div>
          </>
        ) : <button type="button" className={`mt-3 ${primary}`} onClick={() => setDoing('setup')}>Set up two-step sign-in</button>}
      {user.role === 'admin' ? (
        <label className="mt-4 flex items-start gap-2 text-sm text-ink-soft">
          <input type="checkbox" checked={required} disabled={!user.two_step && !required} onChange={e => void setRequired(e.target.checked)} className="mt-0.5" />
          <span>Require it for everyone at {user.company.name}
            {!user.two_step && !required && <span className="block text-xs font-medium text-ink-soft [&_input]:font-normal">Set it up for yourself first.</span>}
          </span>
        </label>
      ) : required && <p className="mt-3 text-xs text-ink-muted">Your company requires it.</p>}
      {error && <p className="mt-2 text-xs text-warn" role="alert">{error}</p>}
    </section>
  );
}
