import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { apiGet } from '../lib/api';
import { useAuth, useAuthStore, type Invitation } from '../lib/auth';
import { useDocumentTitle } from '../lib/useDocumentTitle';

const field = 'w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500';
const primary = 'w-full px-3 py-2 bg-blue-600 text-white text-sm font-medium rounded hover:bg-blue-500 disabled:opacity-50';
const textLink = 'text-blue-400 hover:text-blue-300';
const message = (err: unknown) => (err instanceof Error && err.message ? err.message : 'That did not work. Try again.');

/** The card every screen before sign-in is shown in. */
function Card({ title, children }: { title: string; children: ReactNode }) {
  useDocumentTitle(title);
  return (
    <main className="min-h-screen bg-zinc-950 flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm border border-zinc-800 bg-zinc-900 rounded-lg p-6">
        <p className="text-sm text-zinc-400">Magnum Opus</p>
        <h1 className="mt-1 text-lg font-semibold text-zinc-100 tracking-tight">{title}</h1>
        {children}
      </div>
    </main>
  );
}

interface InputSpec { key: string; label: string; type?: string; autoComplete: string; maxLength?: number; minLength?: number; value?: string }
const NEW_PASSWORD: InputSpec = { key: 'password', label: 'Password (10 characters or more)', type: 'password', autoComplete: 'new-password', minLength: 10, maxLength: 200 };
const NAME: InputSpec = { key: 'name', label: 'Your name', autoComplete: 'name', maxLength: 100 };
const EMAIL: InputSpec = { key: 'email', label: 'Work email', type: 'email', autoComplete: 'username', maxLength: 200 };

/** A short form of text fields; `send` throws with the message to show when it fails. */
function AccountForm({ fields, action, busyAction, send }: {
  fields: InputSpec[]; action: string; busyAction: string; send: (values: Record<string, string>) => Promise<void>;
}) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map(f => [f.key, f.value ?? ''])));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try { await send(values); } catch (err) { setError(message(err)); }
    setBusy(false);
  };
  return (
    <form data-no-guard onSubmit={submit} className="mt-4 space-y-4">
      {fields.map((f, i) => (
        <label key={f.key} className="block">
          <span className="text-xs text-zinc-400 mb-1 block">{f.label}</span>
          <input type={f.type ?? 'text'} autoComplete={f.autoComplete} autoFocus={i === 0} required minLength={f.minLength} maxLength={f.maxLength}
            value={values[f.key]} onChange={e => setValues({ ...values, [f.key]: e.target.value })} className={field} />
        </label>
      ))}
      {error && <p className="text-xs text-amber-400" role="alert">{error}</p>}
      <button type="submit" disabled={busy} className={primary}>{busy ? busyAction : action}</button>
    </form>
  );
}

function SignInScreen() {
  const { login, signUpOpen } = useAuthStore();
  return (
    <Card title="Sign in">
      <AccountForm action="Sign in" busyAction="Signing in..." send={v => login(v.email, v.password)} fields={[
        { key: 'email', label: 'Email', type: 'email', autoComplete: 'username' },
        { key: 'password', label: 'Password', type: 'password', autoComplete: 'current-password' },
      ]} />
      {signUpOpen && <p className="mt-4 text-sm text-zinc-400">New here? <Link to="/signup" className={textLink}>Create a company account</Link></p>}
      <p className="mt-3 text-xs text-zinc-500">Forgot your password, or need an account in your company? Ask an admin of your company.</p>
    </Card>
  );
}

const BackToSignIn = () => <p className="mt-4 text-sm text-zinc-400">Have an account? <Link to="/" className={textLink}>Sign in</Link></p>;

function SignUpScreen() {
  const { signup, signUpOpen } = useAuthStore();
  return (
    <Card title="Create a company account">
      {signUpOpen ? (
        <>
          <p className="mt-2 text-sm text-zinc-400">
            Your company gets its own private library, starting with a sample catalog. You are its admin and can invite your engineers and sales people.
          </p>
          <AccountForm action="Create account" busyAction="Creating your library..."
            send={v => signup({ company: v.company, name: v.name, email: v.email, password: v.password })}
            fields={[{ key: 'company', label: 'Company', autoComplete: 'organization', maxLength: 100 }, NAME, EMAIL, NEW_PASSWORD]} />
        </>
      ) : <p className="mt-2 text-sm text-zinc-400">New accounts are closed at the moment. To join a company that is already here, ask its admin for an invitation.</p>}
      <BackToSignIn />
    </Card>
  );
}

function JoinScreen({ token }: { token: string }) {
  const { user, join, logout, roleLabels } = useAuthStore();
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    apiGet<Invitation>(`/api/auth/join/${encodeURIComponent(token)}`).then(setInvitation).catch(err => setError(message(err)));
  }, [token]);

  if (error) {
    return (
      <Card title="Invitation">
        <p className="mt-2 text-sm text-amber-400" role="alert">{error}</p>
        {user ? <p className="mt-4 text-sm"><Link to="/" className={textLink}>Go to your projects</Link></p> : <BackToSignIn />}
      </Card>
    );
  }
  if (!invitation) return <Card title="Invitation"><p className="mt-2 text-sm text-zinc-400" aria-live="polite">Loading...</p></Card>;
  if (user) {
    return (
      <Card title={`Join ${invitation.company}`}>
        <p className="mt-2 text-sm text-zinc-400">
          You are signed in as {user.name} ({user.email}) at {user.company.name}. This invitation is for {invitation.email}. Sign out to use it.
        </p>
        <button type="button" onClick={() => logout(`/join/${encodeURIComponent(token)}`)} className={`mt-4 ${primary}`}>Sign out and use the invitation</button>
        <p className="mt-4 text-sm"><Link to="/" className={textLink}>Stay signed in</Link></p>
      </Card>
    );
  }
  return (
    <Card title={`Join ${invitation.company}`}>
      <p className="mt-2 text-sm text-zinc-400">You will sign in with {invitation.email}. Your role: {roleLabels[invitation.role]}.</p>
      <AccountForm action="Join" busyAction="Joining..." fields={[NAME, NEW_PASSWORD]} send={v => join(token, { name: v.name, password: v.password })} />
      <BackToSignIn />
    </Card>
  );
}

/** The owner of the data from before accounts existed takes it over with a code only they have. */
function ClaimScreen() {
  const setup = useAuthStore(s => s.setup);
  const code = new URLSearchParams(useLocation().hash.slice(1)).get('code') ?? '';
  return (
    <Card title="Take over the existing library">
      <p className="mt-2 text-sm text-zinc-400">
        The projects, quotes and catalog made before accounts existed are waiting for their owner. The claim code is set on the server.
      </p>
      <AccountForm action="Create admin account" busyAction="Creating account..."
        send={v => setup({ name: v.name, email: v.email, password: v.password, claim_code: v.code.trim() })}
        fields={[NAME, EMAIL, NEW_PASSWORD, { key: 'code', label: 'Claim code', autoComplete: 'off', value: code }]} />
      <BackToSignIn />
    </Card>
  );
}

/** Shows the app once the server has said who this is; the screens to sign in, sign up or join otherwise. */
export function AuthGate({ children }: { children: ReactNode }) {
  const { ready, failed, signInRequired, claimOpen, user, load } = useAuthStore();
  const { pathname } = useLocation();
  useEffect(() => { load(); }, [load]);

  if (!ready) return <div className="min-h-screen bg-zinc-950" aria-busy="true" />;
  if (failed) {
    return (
      <div className="min-h-screen bg-zinc-950 flex items-center justify-center px-4">
        <div className="text-center">
          <p className="text-sm text-zinc-300">The server could not be reached.</p>
          <button onClick={() => load()} className="mt-3 px-3 py-1.5 bg-zinc-800 text-zinc-200 text-sm rounded hover:bg-zinc-700">Try again</button>
        </div>
      </div>
    );
  }
  if (!signInRequired) return <>{children}</>;
  const invitation = /^\/join\/([^/]+)\/?$/.exec(pathname)?.[1];
  if (invitation) return <JoinScreen key={invitation} token={invitation} />;
  if (user) return <>{children}</>;
  if (/^\/signup\/?$/.test(pathname)) return <SignUpScreen />;
  if (claimOpen && /^\/claim\/?$/.test(pathname)) return <ClaimScreen />;
  return <SignInScreen />;
}

/** Header menu: who is signed in, their role, and sign out. Nothing while sign-in is not set up. */
export function UserMenu() {
  const { user, roleLabel } = useAuth();
  const logout = useAuthStore(s => s.logout);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  if (!user) return null;
  const initials = user.name.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div ref={box} className="relative shrink-0">
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={`Account: ${user.name}`} onClick={() => setOpen(o => !o)}
        className="flex items-center gap-2 rounded border border-zinc-700 px-2 py-1 text-xs text-zinc-300 hover:text-zinc-100 hover:border-zinc-600">
        <span aria-hidden="true" className="flex h-5 w-5 items-center justify-center rounded-full bg-zinc-700 text-[10px] font-semibold text-zinc-100">{initials}</span>
        <span className="hidden lg:inline max-w-[10rem] truncate">{user.name}</span>
      </button>
      {open && (
        <div role="menu" className="anim-pop absolute right-0 z-40 mt-1 w-56 rounded-lg border border-zinc-700 bg-zinc-900 p-3 shadow-xl">
          <p className="text-sm text-zinc-100 truncate">{user.name}</p>
          <p className="text-xs text-zinc-500 truncate">{user.email}</p>
          <p className="mt-1 text-xs text-zinc-400 truncate">{user.company.name}, {roleLabel}</p>
          <div className="mt-3 flex flex-col gap-1 border-t border-zinc-800 pt-2">
            {user.role === 'admin' && (
              <Link role="menuitem" to="/settings#users" onClick={() => setOpen(false)} className="rounded px-2 py-1 text-sm text-zinc-300 hover:bg-zinc-800">Manage users</Link>
            )}
            <button role="menuitem" type="button" onClick={() => { setOpen(false); logout(); }} className="rounded px-2 py-1 text-left text-sm text-zinc-300 hover:bg-zinc-800">Sign out</button>
          </div>
        </div>
      )}
    </div>
  );
}
