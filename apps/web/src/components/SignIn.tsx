import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuth, useAuthStore } from '../lib/auth';

const field = 'w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500';

function SignInScreen() {
  const login = useAuthStore(s => s.login);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try { await login(email, password); } catch (err) { setError(err instanceof Error && err.message ? err.message : 'Could not sign in. Try again.'); }
    setBusy(false);
  };

  return (
    <div className="min-h-screen bg-zinc-950 flex items-center justify-center px-4">
      <form data-no-guard onSubmit={submit} className="w-full max-w-sm border border-zinc-800 bg-zinc-900 rounded-lg p-6 space-y-4">
        <div>
          <h1 className="text-lg font-semibold text-zinc-100 tracking-tight">Magnum Opus</h1>
          <p className="text-sm text-zinc-400 mt-1">Sign in to continue.</p>
        </div>
        <label className="block">
          <span className="text-xs text-zinc-400 mb-1 block">Email</span>
          <input type="email" autoComplete="username" autoFocus required value={email} onChange={e => setEmail(e.target.value)} className={field} />
        </label>
        <label className="block">
          <span className="text-xs text-zinc-400 mb-1 block">Password</span>
          <input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} className={field} />
        </label>
        {error && <p className="text-xs text-amber-400" role="alert">{error}</p>}
        <button type="submit" disabled={busy} className="w-full px-3 py-2 bg-blue-600 text-white text-sm font-medium rounded hover:bg-blue-500 disabled:opacity-50">
          {busy ? 'Signing in...' : 'Sign in'}
        </button>
        <p className="text-xs text-zinc-500">Forgot your password, or need an account? Ask an admin: they can set a new password under Settings, Users.</p>
      </form>
    </div>
  );
}

/** Shows the app once the server has said who this is; the sign-in screen when an account is needed. */
export function AuthGate({ children }: { children: ReactNode }) {
  const { ready, failed, signInRequired, user, load } = useAuthStore();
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
  if (signInRequired && !user) return <SignInScreen />;
  return <>{children}</>;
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
          <p className="mt-1 text-xs text-zinc-400">Role: {roleLabel}</p>
          <div className="mt-3 flex flex-col gap-1 border-t border-zinc-800 pt-2">
            {user.role === 'admin' && (
              <Link role="menuitem" to="/settings" state={{ section: 'users' }} onClick={() => setOpen(false)} className="rounded px-2 py-1 text-sm text-zinc-300 hover:bg-zinc-800">Manage users</Link>
            )}
            <button role="menuitem" type="button" onClick={() => { setOpen(false); logout(); }} className="rounded px-2 py-1 text-left text-sm text-zinc-300 hover:bg-zinc-800">Sign out</button>
          </div>
        </div>
      )}
    </div>
  );
}
