import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { apiGet, apiPost } from '../lib/api';
import { useAuth, useAuthStore, type Invitation } from '../lib/auth';
import { ImpellerMark } from './Impeller';
import { CodeField, TwoStepSetup } from './TwoStep';
import { useDocumentTitle } from '../lib/useDocumentTitle';

const field = 'field';
const primary = 'btn btn-primary w-full';
const textLink = 'link';
const message = (err: unknown) => (err instanceof Error && err.message ? err.message : 'That did not work. Try again.');

/** The card every screen before sign-in is shown in. */
function Card({ title, children }: { title: string; children: ReactNode }) {
  useDocumentTitle(title);
  return (
    <main className="flex min-h-screen flex-col items-center bg-ground px-4 py-8 sm:justify-center">
      <div className="w-full max-w-md">
        <p className="mb-5 flex items-center gap-2.5 text-xl font-bold text-brand-dark">
          <ImpellerMark className="h-8 w-8 text-brand" />
          Magnum Opus
        </p>
        <div className="card p-5 sm:p-8">
          <h1 className="text-xl font-bold text-ink">{title}</h1>
          {children}
        </div>
      </div>
    </main>
  );
}

interface InputSpec { key: string; label: string; type?: string; autoComplete: string; maxLength?: number; minLength?: number; value?: string }
const NEW_PASSWORD: InputSpec = { key: 'password', label: 'Password (10 characters or more)', type: 'password', autoComplete: 'new-password', minLength: 10, maxLength: 200 };
const COMPANY: InputSpec = { key: 'company', label: 'Company', autoComplete: 'organization', maxLength: 100 };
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
    <form data-no-guard onSubmit={submit} className="mt-5 space-y-4">
      {fields.map((f, i) => (
        <label key={f.key} className="block">
          <span className="field-label">{f.label}</span>
          <input type={f.type ?? 'text'} autoComplete={f.autoComplete} autoFocus={i === 0} required minLength={f.minLength} maxLength={f.maxLength}
            value={values[f.key]} onChange={e => setValues({ ...values, [f.key]: e.target.value })} className={field} />
        </label>
      ))}
      {error && <p className="text-sm text-bad" role="alert">{error}</p>}
      <button type="submit" disabled={busy} className={primary}>{busy ? busyAction : action}</button>
    </form>
  );
}

/** The second step: the code from the authenticator app, or a backup code. */
function CodeScreen({ onCode, onBack }: { onCode: (code: string) => Promise<void>; onBack: () => void }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try { await onCode(code); } catch (err) { setError(message(err)); setCode(''); }
    setBusy(false);
  };
  return (
    <Card title="Enter your code">
      <p className="mt-2 text-sm text-ink-muted">Open your authenticator app and type the 6-digit code for Magnum Opus.</p>
      <form data-no-guard onSubmit={submit} className="mt-4 space-y-4">
        <CodeField value={code} onChange={setCode} label="Code" />
        {error && <p className="text-xs text-warn" role="alert">{error}</p>}
        <button type="submit" disabled={busy} className={primary}>{busy ? 'Signing in...' : 'Sign in'}</button>
      </form>
      <p className="mt-4 text-xs text-ink-muted">No phone at hand? Type one of your backup codes instead. Without those, an admin of your company can turn two-step sign-in off for you.</p>
      <p className="mt-3 text-sm"><button type="button" onClick={onBack} className={textLink}>Back</button></p>
    </Card>
  );
}

/** The company requires two-step sign-in and this person has not set it up. */
function MustSetUpScreen() {
  const { user, load, logout } = useAuthStore();
  return (
    <Card title="Set up two-step sign-in">
      <p className="mt-2 text-sm text-ink-muted">{user?.company.name} requires a code from an authenticator app on your phone, as well as your password.</p>
      <TwoStepSetup onDone={() => void load()} />
      <p className="mt-4 text-sm"><button type="button" onClick={() => void logout()} className={textLink}>Sign out</button></p>
    </Card>
  );
}

function SignInScreen() {
  const { login, signUpOpen, emailOn } = useAuthStore();
  // Kept only while the code is typed: the server checks both together
  const [first, setFirst] = useState<{ email: string; password: string } | null>(null);
  if (first) return <CodeScreen onCode={async code => { await login(first.email, first.password, code); }} onBack={() => setFirst(null)} />;
  return (
    <Card title="Sign in">
      <AccountForm action="Sign in" busyAction="Signing in..." send={async v => { if (await login(v.email, v.password)) setFirst({ email: v.email, password: v.password }); }} fields={[
        { key: 'email', label: 'Email', type: 'email', autoComplete: 'username' },
        { key: 'password', label: 'Password', type: 'password', autoComplete: 'current-password' },
      ]} />
      {signUpOpen && <p className="mt-4 text-sm text-ink-muted">New here? <Link to="/signup" className={textLink}>Create a company account</Link></p>}
      {emailOn && <p className="mt-3 text-sm text-ink-muted"><Link to="/forgot-password" className={textLink}>Forgot your password?</Link></p>}
      <p className="mt-3 text-sm text-ink-muted">{emailOn ? 'Need an account in your company?' : 'Forgot your password, or need an account in your company?'} Ask an admin of your company.</p>
    </Card>
  );
}

const BackToSignIn = () => <p className="mt-4 text-sm text-ink-muted">Have an account? <Link to="/" className={textLink}>Sign in</Link></p>;

function SignUpScreen() {
  const { signup, requestSignup, signUpOpen, emailOn } = useAuthStore();
  const [sentTo, setSentTo] = useState('');
  if (sentTo) {
    return (
      <Card title="Look in your inbox">
        <p className="mt-2 text-sm text-ink-soft" role="status">
          We sent an email to {sentTo}. Open the link in it to choose a password and finish your account. It works for 24 hours.
        </p>
        <p className="mt-3 text-sm text-ink-muted">Nothing there after a few minutes? Look in the spam folder, or <button type="button" onClick={() => setSentTo('')} className={textLink}>try again</button>.</p>
        <BackToSignIn />
      </Card>
    );
  }
  return (
    <Card title="Create a company account">
      {signUpOpen ? (
        <>
          <p className="mt-2 text-sm text-ink-soft">
            Your company gets its own private library, starting with a sample catalog. You are its admin and can invite your engineers and sales people.
          </p>
          {emailOn ? (
            <AccountForm action="Continue" busyAction="Sending an email..." fields={[COMPANY, NAME, EMAIL]}
              send={async v => { await requestSignup({ company: v.company, name: v.name, email: v.email }); setSentTo(v.email.trim()); }} />
          ) : (
            <AccountForm action="Create account" busyAction="Creating your library..." fields={[COMPANY, NAME, EMAIL, NEW_PASSWORD]}
              send={v => signup({ company: v.company, name: v.name, email: v.email, password: v.password })} />
          )}
        </>
      ) : <p className="mt-2 text-sm text-ink-soft">New accounts are closed at the moment. To join a company that is already here, ask its admin for an invitation.</p>}
      <BackToSignIn />
    </Card>
  );
}

/** The token of an emailed link. It follows the #, so it is never sent along with a page request. */
const useLinkToken = () => useLocation().hash.slice(1);

/** From the sign-up email: check the names, choose a password. */
function ConfirmSignUpScreen() {
  const token = useLinkToken();
  const confirmSignup = useAuthStore(s => s.confirmSignup);
  const [request, setRequest] = useState<{ email: string; company: string | null; name: string | null } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    apiPost<{ email: string; company: string | null; name: string | null }>('/api/auth/signup/link', { token }).then(setRequest).catch(err => setError(message(err)));
  }, [token]);

  if (error) {
    return (
      <Card title="Create a company account">
        <p className="mt-2 text-sm text-bad" role="alert">{error}</p>
        <p className="mt-4 text-sm"><Link to="/signup" className={textLink}>Start again</Link></p>
        <BackToSignIn />
      </Card>
    );
  }
  if (!request) return <Card title="Create a company account"><p className="mt-2 text-sm text-ink-soft" aria-live="polite">Loading...</p></Card>;
  return (
    <Card title="Finish your account">
      <p className="mt-2 text-sm text-ink-soft">{request.email} is confirmed. Check the names and choose a password.</p>
      <AccountForm action="Create account" busyAction="Creating your library..."
        fields={[{ ...COMPANY, value: request.company ?? '' }, { ...NAME, value: request.name ?? '' }, NEW_PASSWORD]}
        send={v => confirmSignup({ token, company: v.company, name: v.name, password: v.password })} />
    </Card>
  );
}

function ForgotPasswordScreen() {
  const emailOn = useAuthStore(s => s.emailOn);
  const [sentTo, setSentTo] = useState('');
  return (
    <Card title="Reset your password">
      {!emailOn ? <p className="mt-2 text-sm text-ink-soft">Ask an admin of your company to set a new password for you.</p>
        : sentTo ? (
          <p className="mt-2 text-sm text-ink-soft" role="status">
            If {sentTo} has an account, a link to choose a new password is on its way. It works for one hour. Look in the spam folder if it does not arrive.
          </p>
        ) : (
          <>
            <p className="mt-2 text-sm text-ink-soft">Enter the email address you sign in with, and we send you a link to choose a new password.</p>
            <AccountForm action="Send the link" busyAction="Sending..." fields={[{ ...EMAIL, label: 'Email' }]}
              send={async v => { await apiPost('/api/auth/password/forgot', { email: v.email }); setSentTo(v.email.trim()); }} />
          </>
        )}
      <p className="mt-4 text-sm"><Link to="/" className={textLink}>Back to sign in</Link></p>
    </Card>
  );
}

function ResetPasswordScreen() {
  const token = useLinkToken();
  const resetPassword = useAuthStore(s => s.resetPassword);
  const [saved, setSaved] = useState(false);
  if (saved) {
    return (
      <Card title="Your password is changed">
        <p className="mt-2 text-sm text-ink-muted" role="status">Sign in with it and the code from your authenticator app.</p>
        <p className="mt-4 text-sm"><Link to="/" className={textLink}>Sign in</Link></p>
      </Card>
    );
  }
  return (
    <Card title="Choose a new password">
      <p className="mt-2 text-sm text-ink-muted">This signs you out on every other device.</p>
      <AccountForm action="Save password" busyAction="Saving..." fields={[{ ...NEW_PASSWORD, label: 'New password (10 characters or more)' }]}
        send={async v => setSaved(await resetPassword(token, v.password))} />
      <p className="mt-4 text-sm"><Link to="/forgot-password" className={textLink}>Send a new link</Link></p>
    </Card>
  );
}

/** A button rather than on opening: mail filters open links too, and would use this one up. */
function VerifyEmailScreen() {
  const token = useLinkToken();
  const load = useAuthStore(s => s.load);
  const [done, setDone] = useState(false);
  return (
    <Card title="Confirm your email address">
      {done ? (
        <>
          <p className="mt-2 text-sm text-ink-soft" role="status">Thank you, your address is confirmed.</p>
          <p className="mt-4 text-sm"><Link to="/" className={textLink}>Go to your projects</Link></p>
        </>
      ) : <AccountForm action="Confirm my address" busyAction="Confirming..." fields={[]} send={async () => { await apiPost('/api/auth/email/confirm', { token }); setDone(true); await load(); }} />}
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
        <p className="mt-2 text-sm text-bad" role="alert">{error}</p>
        {user ? <p className="mt-4 text-sm"><Link to="/" className={textLink}>Go to your projects</Link></p> : <BackToSignIn />}
      </Card>
    );
  }
  if (!invitation) return <Card title="Invitation"><p className="mt-2 text-sm text-ink-soft" aria-live="polite">Loading...</p></Card>;
  if (user) {
    return (
      <Card title={`Join ${invitation.company}`}>
        <p className="mt-2 text-sm text-ink-soft">
          You are signed in as {user.name} ({user.email}) at {user.company.name}. This invitation is for {invitation.email}. Sign out to use it.
        </p>
        <button type="button" onClick={() => logout(`/join/${encodeURIComponent(token)}`)} className={`mt-4 ${primary}`}>Sign out and use the invitation</button>
        <p className="mt-4 text-sm"><Link to="/" className={textLink}>Stay signed in</Link></p>
      </Card>
    );
  }
  return (
    <Card title={`Join ${invitation.company}`}>
      <p className="mt-2 text-sm text-ink-soft">You will sign in with {invitation.email}. Your role: {roleLabels[invitation.role]}.</p>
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
      <p className="mt-2 text-sm text-ink-soft">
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

  if (!ready) return <div className="min-h-screen bg-ground" aria-busy="true" />;
  if (failed) {
    return (
      <div className="min-h-screen bg-ground flex items-center justify-center px-4">
        <div className="text-center">
          <p className="text-lg font-semibold text-ink">The server could not be reached.</p>
          <button onClick={() => load()} className="btn mt-4">Try again</button>
        </div>
      </div>
    );
  }
  if (!signInRequired) return <>{children}</>;
  const invitation = /^\/join\/([^/]+)\/?$/.exec(pathname)?.[1];
  if (invitation) return <JoinScreen key={invitation} token={invitation} />;
  // Pages an email links to. They work whoever is signed in, as the link says whose they are.
  const page = pathname.replace(/\/+$/, '');
  if (page === '/confirm-signup') return <ConfirmSignUpScreen />;
  if (page === '/reset-password') return <ResetPasswordScreen />;
  if (page === '/verify-email') return <VerifyEmailScreen />;
  if (user) return user.company.two_step_required && !user.two_step ? <MustSetUpScreen /> : <>{children}</>;
  if (page === '/forgot-password') return <ForgotPasswordScreen />;
  if (/^\/signup\/?$/.test(pathname)) return <SignUpScreen />;
  if (claimOpen && /^\/claim\/?$/.test(pathname)) return <ClaimScreen />;
  return <SignInScreen />;
}

/** Asks a person whose address was never confirmed to do so, as a password reset goes there. */
export function ConfirmEmailNotice() {
  const { user, emailOn } = useAuthStore();
  const [hidden, setHidden] = useState(() => sessionStorage.getItem(NOTICE_KEY) === '1');
  const [state, setState] = useState<'ask' | 'sending' | 'sent'>('ask');
  const [error, setError] = useState('');
  if (!user || !emailOn || user.email_verified || hidden) return null;
  const send = async () => {
    setState('sending');
    setError('');
    try { await apiPost('/api/auth/email/send', {}); setState('sent'); } catch (err) { setError(message(err)); setState('ask'); }
  };
  return (
    <div role="status" className="print:hidden border-b border-line bg-white px-3 sm:px-6 py-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-soft">
      <span>{state === 'sent' ? `We sent a link to ${user.email}. Open it to confirm the address.`
        : `Confirm that ${user.email} is yours, so you can reset your password if you forget it.`}</span>
      {error && <span className="text-warn" role="alert">{error}</span>}
      {state !== 'sent' && <button type="button" disabled={state === 'sending'} onClick={send} className={`${textLink} disabled:opacity-50`}>Send me a link</button>}
      <button type="button" onClick={() => { sessionStorage.setItem(NOTICE_KEY, '1'); setHidden(true); }} className="text-ink-muted hover:text-ink-soft">{state === 'sent' ? 'Close' : 'Not now'}</button>
    </div>
  );
}
const NOTICE_KEY = 'magnum-opus.confirm-email-later';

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
        className="flex items-center gap-2 rounded border border-white/35 px-2.5 py-1.5 text-xs font-medium text-white/85 hover:border-white/70 hover:text-white">
        <span aria-hidden="true" className="flex h-5 w-5 items-center justify-center rounded-full bg-tone-strong text-xs font-semibold text-ink">{initials}</span>
        <span className="hidden lg:inline max-w-[10rem] truncate">{user.name}</span>
      </button>
      {open && (
        <div role="menu" className="anim-pop absolute right-0 z-40 mt-1 w-56 rounded-lg border border-line bg-white p-3 shadow-xl">
          <p className="text-sm font-semibold text-ink truncate">{user.name}</p>
          <p className="text-xs text-ink-muted truncate">{user.email}</p>
          <p className="mt-1 text-xs text-ink-muted truncate">{user.company.name}, {roleLabel}</p>
          <div className="mt-3 flex flex-col gap-1 border-t border-line pt-2">
            {user.role === 'admin' && (
              <Link role="menuitem" to="/settings#users" onClick={() => setOpen(false)} className="rounded px-2 py-2 text-sm text-ink hover:bg-tone">Manage users</Link>
            )}
            <Link role="menuitem" to="/settings#two-step" onClick={() => setOpen(false)} className="rounded px-2 py-2 text-sm text-ink hover:bg-tone">Two-step sign-in</Link>
            <button role="menuitem" type="button" onClick={() => { setOpen(false); logout(); }} className="rounded px-2 py-2 text-left text-sm text-ink hover:bg-tone">Sign out</button>
          </div>
        </div>
      )}
    </div>
  );
}
