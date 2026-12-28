import { useEffect, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { apiDelete, apiGet, apiPost, apiPut } from '../lib/api';
import { useAuth, useAuthStore, type Role } from '../lib/auth';
import { confirmDialog } from './ConfirmDialog';

interface UserRow { id: string; name: string; email: string; role: Role; active: boolean; two_step: boolean; last_login_at: string | null }

const field = 'w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500';
const label = 'block text-xs text-zinc-400';
const ROLE_HELP: Record<Role, string> = {
  sales: 'Configures pumps and makes quotes',
  engineering: 'Loads the catalog and model data, and can do everything sales does',
  admin: 'Everything, including prices, company settings and people',
};
const ROLE_ORDER: Role[] = ['sales', 'engineering', 'admin'];

function message(err: unknown) { return err instanceof Error && err.message ? err.message : 'That did not work. Try again.'; }

function RoleGuide() {
  const labels = useAuthStore(s => s.roleLabels);
  return (
    <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
      {ROLE_ORDER.map(r => (
        <div key={r} className="rounded border border-zinc-800 px-3 py-2">
          <dt className="text-zinc-200 font-medium">{labels[r]}</dt>
          <dd className="text-zinc-500 mt-0.5">{ROLE_HELP[r]}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The first admin account. Creating it switches sign-in on for everyone. */
function FirstAdmin() {
  const setup = useAuthStore(s => s.setup);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!(await confirmDialog(
      'Turn on sign-in? From now on everyone needs an account to open the app. You will be the admin and can add the others here. Keep your password safe.',
      'Create account and turn on',
    ))) return;
    setBusy(true);
    setError('');
    try { await setup({ name, email, password }); } catch (err) { setError(message(err)); }
    setBusy(false);
  };

  return (
    <>
      <p className="text-xs text-zinc-500 mt-0.5 mb-3">
        Sign-in is off: anyone with the address can open and change everything. Create the first admin account to turn it on.
        After that, each person signs in, their name goes on model revisions, and their role decides what they may change.
      </p>
      <RoleGuide />
      <form onSubmit={submit} className="mt-4 grid gap-3 items-end grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_auto]">
        <label className={label}>Your name
          <input required maxLength={100} autoComplete="name" value={name} onChange={e => setName(e.target.value)} className={`${field} mt-1`} />
        </label>
        <label className={label}>Email
          <input required type="email" maxLength={200} autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} className={`${field} mt-1`} />
        </label>
        <label className={label}>Password (10 characters or more)
          <input required type="password" minLength={10} maxLength={200} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} className={`${field} mt-1`} />
        </label>
        <button type="submit" disabled={busy} className="px-3 py-2 bg-blue-600 text-white text-sm rounded hover:bg-blue-500 disabled:opacity-50">Create admin account</button>
      </form>
      {error && <p className="text-xs text-amber-400 mt-2" role="alert">{error}</p>}
    </>
  );
}

function Row({ u, self, onChange, onClearTwoStep }: { u: UserRow; self: boolean; onChange: (patch: Record<string, unknown>) => Promise<boolean>; onClearTwoStep: () => void }) {
  const labels = useAuthStore(s => s.roleLabels);
  const [name, setName] = useState(u.name);
  const [newPassword, setNewPassword] = useState<string | null>(null);

  const savePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword && await onChange({ password: newPassword })) setNewPassword(null);
  };

  return (
    <li className={`px-3 py-3 ${u.active ? '' : 'opacity-60'}`}>
      <div className="grid gap-2 items-center grid-cols-1 sm:grid-cols-[1fr_1fr_9rem_auto]">
        <input aria-label="Name" value={name} maxLength={100} onChange={e => setName(e.target.value)}
          onBlur={async () => { if (name.trim() && name.trim() !== u.name) { if (!(await onChange({ name }))) setName(u.name); } else setName(u.name); }} className={field} />
        <div className="min-w-0">
          <p className="text-sm text-zinc-300 truncate">{u.email}{self && <span className="text-zinc-500"> (you)</span>}</p>
          <p className="text-xs text-zinc-500">
            {!u.active ? 'Switched off' : u.last_login_at ? `Last signed in ${new Date(u.last_login_at).toLocaleDateString()}` : 'Has not signed in yet'}{u.two_step && ', two-step on'}
          </p>
        </div>
        <select aria-label={`Role of ${u.name}`} value={u.role} onChange={e => onChange({ role: e.target.value })} className={field}>
          {ROLE_ORDER.map(r => <option key={r} value={r}>{labels[r]}</option>)}
        </select>
        <div className="flex gap-3 text-xs whitespace-nowrap">
          <button type="button" onClick={() => setNewPassword(newPassword === null ? '' : null)} className="text-blue-400 hover:text-blue-300">{u.two_step && !self ? 'Password and two-step' : 'Set password'}</button>
          {!self && (
            <button type="button" className="text-zinc-400 hover:text-zinc-200" onClick={async () => {
              if (u.active && !(await confirmDialog(
                `Switch off ${u.name}? They are signed out and cannot sign in again until you switch the account back on. Their name stays on past revisions.`,
                'Switch off',
              ))) return;
              onChange({ active: !u.active });
            }}>{u.active ? 'Switch off' : 'Switch on'}</button>
          )}
        </div>
      </div>
      {newPassword !== null && (
        <form onSubmit={savePassword} className="mt-2 flex flex-wrap items-end gap-2">
          <label className={`${label} w-64`}>New password (10 characters or more)
            <input autoFocus required type="password" minLength={10} maxLength={200} autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)} className={`${field} mt-1`} />
          </label>
          <button type="submit" className="px-3 py-2 bg-blue-600 text-white text-sm rounded hover:bg-blue-500">Save password</button>
          <button type="button" onClick={() => setNewPassword(null)} className="text-xs text-zinc-500 hover:text-zinc-300 py-2">Cancel</button>
          <p className="basis-full text-xs text-zinc-500">{self ? 'You will be asked to sign in again with the new password.' : 'They are signed out everywhere and sign in with the new password. Tell them what it is.'}</p>
          {u.two_step && !self && (
            <p className="basis-full text-xs text-zinc-500">
              Lost their phone and backup codes?{' '}
              <button type="button" onClick={onClearTwoStep} className="text-blue-400 hover:text-blue-300">Turn off two-step sign-in for them</button>
            </p>
          )}
        </form>
      )}
    </li>
  );
}

/** Largest quote discount sales and engineering may issue without an admin's approval. */
function DiscountLimits() {
  const labels = useAuthStore(s => s.roleLabels);
  const [limits, setLimits] = useState<{ sales: number | null; engineering: number | null } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { apiGet<typeof limits>('/api/settings/discount-limits').then(setLimits).catch(err => setError(message(err))); }, []);
  if (!limits) return error ? <p className="text-xs text-amber-400 mt-4" role="alert">{error}</p> : null;

  const save = async (role: 'sales' | 'engineering', text: string) => {
    const next = text.trim() === '' ? null : Number(text);
    if (next === limits[role]) return;
    setError('');
    try { setLimits(await apiPut('/api/settings/discount-limits', { [role]: next })); } catch (err) { setError(message(err)); }
  };

  return (
    <div className="mt-6">
      <h4 className="text-sm font-medium text-zinc-200">Discount limits on quotes</h4>
      <p className="text-xs text-zinc-500 mt-0.5 mb-3">
        The largest discount a role can issue on its own. A quote above it needs an admin's approval on the quote before it can be issued. Leave empty for no limit.
      </p>
      <div className="grid grid-cols-2 gap-3 max-w-md">
        {(['sales', 'engineering'] as const).map(role => (
          <label key={role} className={label}>{labels[role]}, largest discount (%)
            <input key={`${role}-${limits[role]}`} type="number" min={0} max={100} step={0.5} defaultValue={limits[role] ?? ''} placeholder="No limit"
              onBlur={e => save(role, e.target.value)} className={`${field} mt-1`} />
          </label>
        ))}
      </div>
      {error && <p className="text-xs text-amber-400 mt-2" role="alert">{error}</p>}
    </div>
  );
}

interface Invite { id: string; email: string; role: Role; created_by: string | null; expires_at: string }
interface Team { users: UserRow[]; invites: Invite[] }

/** Invite a new colleague, by email where the server sends it or else with a link to pass on, and list the open invitations. */
function Invitations({ invites, onTeam }: { invites: Invite[]; onTeam: (t: Team) => void }) {
  const { roleLabels: labels, emailOn } = useAuthStore();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('sales');
  const [link, setLink] = useState<{ email: string; url: string } | null>(null);
  const [sent, setSent] = useState<{ email: string; role: Role } | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const invite = async (to: { email: string; role: Role }, byEmail: boolean) => {
    setBusy(true);
    setError('');
    setSent(null);
    setLink(null);
    try {
      const { token, emailed, users, invites: open } = await apiPost<Team & { token: string | null; emailed: boolean }>('/api/auth/invites', { ...to, send_email: byEmail });
      onTeam({ users, invites: open });
      if (emailed) setSent(to);
      if (token) setLink({ email: to.email, url: `${window.location.origin}/join/${token}` });
      if (token && byEmail) setError('The email could not be sent. Send them the link yourself.');
      setCopied(false);
      setEmail('');
    } catch (err) { setError(message(err)); }
    setBusy(false);
  };
  const copy = async () => {
    if (!link) return;
    try { await navigator.clipboard.writeText(link.url); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setError('Could not copy. Select the address and copy it yourself.'); }
  };
  const withdraw = async (i: Invite) => {
    if (!(await confirmDialog(`Withdraw the invitation for ${i.email}? The link stops working.`, 'Withdraw'))) return;
    setError('');
    try {
      onTeam(await apiDelete<Team>(`/api/auth/invites/${i.id}`));
      if (link?.email.toLowerCase() === i.email.toLowerCase()) setLink(null);
      if (sent?.email.toLowerCase() === i.email.toLowerCase()) setSent(null);
    } catch (err) { setError(message(err)); }
  };

  return (
    <div className="mt-6">
      <h4 className="text-sm font-medium text-zinc-200">Invite someone</h4>
      <form onSubmit={e => { e.preventDefault(); void invite({ email: email.trim(), role }, emailOn); }} className="mt-2 grid gap-3 items-end grid-cols-1 sm:grid-cols-[1fr_9rem_auto]">
        <label className={label}>Email
          <input required type="email" maxLength={200} autoComplete="off" value={email} onChange={e => setEmail(e.target.value)} className={`${field} mt-1`} />
        </label>
        <label className={label}>Role
          <select value={role} onChange={e => setRole(e.target.value as Role)} className={`${field} mt-1`}>
            {ROLE_ORDER.map(r => <option key={r} value={r}>{labels[r]}</option>)}
          </select>
        </label>
        <button type="submit" disabled={busy} className="px-3 py-2 bg-blue-600 text-white text-sm rounded hover:bg-blue-500 disabled:opacity-50">{emailOn ? 'Send invitation' : 'Create invitation link'}</button>
      </form>
      {sent && (
        <p className="mt-3 text-sm text-zinc-300" role="status">
          Invitation sent to {sent.email}. It works once, for 7 days.{' '}
          <button type="button" disabled={busy} onClick={() => invite(sent, false)} className="text-blue-400 hover:text-blue-300 disabled:opacity-50">Get a link instead</button>
          <span className="text-xs text-zinc-500"> (the emailed one stops working)</span>
        </p>
      )}
      {link && (
        <div className="mt-3 rounded-lg border border-zinc-700 p-3" role="status">
          <label className={label}>Invitation link for {link.email}
            <span className="mt-1 flex gap-2">
              <input readOnly value={link.url} onFocus={e => e.target.select()} className={`${field} font-mono`} />
              <button type="button" onClick={copy} className="px-3 py-2 bg-zinc-800 text-zinc-200 text-sm rounded hover:bg-zinc-700">{copied ? 'Copied' : 'Copy'}</button>
            </span>
          </label>
          <p className="mt-2 text-xs text-zinc-500">Send this link to them yourself. It works once, for 7 days, and is shown only now.</p>
        </div>
      )}
      {error && <p className="text-xs text-amber-400 mt-2" role="alert">{error}</p>}
      {invites.length > 0 && (
        <ul aria-label="Open invitations" className="mt-3 divide-y divide-zinc-800 rounded-lg border border-zinc-800">
          {invites.map(i => (
            <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm text-zinc-300 truncate">{i.email}</p>
                <p className="text-xs text-zinc-500">{labels[i.role]}, invited{i.created_by ? ` by ${i.created_by}` : ''}, expires {new Date(i.expires_at).toLocaleDateString()}</p>
              </div>
              <button type="button" onClick={() => withdraw(i)} aria-label={`Withdraw the invitation for ${i.email}`} className="text-xs text-zinc-400 hover:text-zinc-200">Withdraw</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Manage() {
  const me = useAuthStore(s => s.user);
  const [team, setTeam] = useState<Team | null>(null);
  const [error, setError] = useState('');

  useEffect(() => { apiGet<Team>('/api/auth/users').then(setTeam).catch(err => setError(message(err))); }, []);

  const change = async (id: string, patch: Record<string, unknown>) => {
    setError('');
    try { setTeam(await apiPut<Team>(`/api/auth/users/${id}`, patch)); return true; }
    catch (err) { setError(message(err)); return false; }
  };

  const clearTwoStep = async (u: UserRow) => {
    if (!(await confirmDialog(
      `Turn off two-step sign-in for ${u.name}? Make sure it is really them asking. They are signed out everywhere and then sign in with their password alone, until they set it up again.`,
      'Turn off',
    ))) return;
    setError('');
    try { setTeam(await apiDelete<Team>(`/api/auth/users/${u.id}/two-step`)); } catch (err) { setError(message(err)); }
  };

  return (
    <>
      <p className="text-xs text-zinc-500 mt-0.5 mb-3">
        Everyone here belongs to {me?.company.name ?? 'your company'} and can see all of its data. Other companies cannot see any of it. A role decides what a person may change.
      </p>
      <RoleGuide />
      {team === null && !error && <p className="text-xs text-zinc-500 mt-4">Loading...</p>}
      {team && (
        <ul aria-label="People" className="mt-4 divide-y divide-zinc-800 rounded-lg border border-zinc-800">
          {team.users.map(u => <Row key={`${u.id}:${u.name}`} u={u} self={u.id === me?.id} onChange={patch => change(u.id, patch)} onClearTwoStep={() => clearTwoStep(u)} />)}
        </ul>
      )}
      {error && <p className="text-xs text-amber-400 mt-2" role="alert">{error}</p>}
      {team && <Invitations invites={team.invites} onTeam={setTeam} />}
      <DiscountLimits />
    </>
  );
}

/** Settings section: turn sign-in on with the first admin, then manage who has an account and their role. */
export function UsersPanel() {
  const { signInRequired, role, roleLabel } = useAuth();
  const location = useLocation();
  const focus = (location.state as { section?: string } | null)?.section === 'users' || location.hash === '#users';

  return (
    <section id="users" ref={el => { if (el && focus) el.scrollIntoView({ block: 'start' }); }} className="mt-8 border-t border-zinc-800 pt-6">
      <h3 className="text-sm font-medium text-zinc-200">Users and sign-in</h3>
      {!signInRequired ? <FirstAdmin />
        : role === 'admin' ? <Manage />
        : <p className="text-xs text-zinc-500 mt-0.5">You are signed in as {roleLabel}. An admin adds people, changes roles and sets passwords.</p>}
    </section>
  );
}
