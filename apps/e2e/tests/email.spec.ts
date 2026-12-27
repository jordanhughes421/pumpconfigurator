// Accounts on a server that sends email: confirm a sign-up, reset a password, invite a colleague.
// Runs against the API on port 3003, which hands its mail to the small mail server below.
import { createServer, type Server } from 'node:net';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const API = 'http://localhost:3003';
const PASSWORD = 'a-long-test-password';
const inbox: { to: string; body: string }[] = [];
let server: Server;

test.beforeAll(async () => {
  server = createServer(socket => {
    let to = '';
    let data: string | null = null;
    let rest = '';
    socket.on('error', () => {});
    socket.write('220 test\r\n');
    socket.on('data', chunk => {
      rest += chunk.toString();
      for (let end = rest.indexOf('\r\n'); end >= 0; end = rest.indexOf('\r\n')) {
        const line = rest.slice(0, end);
        rest = rest.slice(end + 2);
        if (data !== null) {
          if (line === '.') { inbox.push({ to, body: data }); data = null; socket.write('250 ok\r\n'); }
          else data += `${line}\n`;
        } else if (/^DATA/i.test(line)) { data = ''; socket.write('354 go\r\n'); }
        else if (/^QUIT/i.test(line)) { socket.end('221 bye\r\n'); }
        else {
          to = /^RCPT TO:<(.*)>/i.exec(line)?.[1] ?? to;
          socket.write('250 ok\r\n');
        }
      }
    });
  });
  await new Promise<void>(done => server.listen(3025, done));
});
test.afterAll(() => { server.close(); });

/** The path of the link in the newest email to an address. */
async function linkFor(to: string, page: string): Promise<string> {
  let link = '';
  await expect.poll(() => {
    const mail = inbox.filter(m => m.to === to).at(-1);
    // Long lines arrive broken with "=" at the end (quoted-printable)
    link = mail?.body.replace(/=\n/g, '').match(new RegExp(`http://localhost:5173(/${page}[#/][0-9a-f]{64})`))?.[1] ?? '';
    return link;
  }).not.toBe('');
  return link;
}

async function withEmail(page: Page) {
  await page.route('http://localhost:3001/**', route => route.continue({ url: route.request().url().replace(':3001', ':3003') }));
}
/** Opens a link as a click in an email does: a fresh page, not a change of the # alone. */
async function follow(page: Page, link: string) {
  await page.goto('about:blank');
  await page.goto(link);
}

test('sign up, reset the password and invite a colleague by email', async ({ browser, request }) => {
  const stamp = Date.now();
  const admin = `owner-${stamp}@e2e.invalid`;
  const colleague = `sales-${stamp}@e2e.invalid`;
  const page = await (await browser.newContext()).newPage();
  await withEmail(page);

  // Sign-up makes nothing until the emailed link is opened
  await page.goto('/signup');
  await page.getByLabel('Company').fill('Gamma Pumps');
  await page.getByLabel('Your name').fill('Gail Gamma');
  await page.getByLabel('Work email').fill(admin);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Look in your inbox' })).toBeVisible();
  const signUp = await linkFor(admin, 'confirm-signup');
  expect(inbox.at(-1)!.body).not.toContain('Gamma');
  // Its token is good for nothing else
  const token = signUp.split('#')[1];
  expect((await request.post(`${API}/api/auth/password/reset`, { data: { token, password: PASSWORD } })).status()).toBe(404);
  await follow(page, signUp);
  await expect(page.getByLabel('Company')).toHaveValue('Gamma Pumps');
  await page.getByLabel(/^Password/).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('button', { name: 'Account: Gail Gamma' })).toBeVisible();
  await expect(page.getByText(/^Confirm that/)).toHaveCount(0);
  expect((await request.post(`${API}/api/auth/signup/confirm`, { data: { token, company: 'X', name: 'X', password: PASSWORD } })).status()).toBe(404);

  // Signing up again with the address answers the same, and only its owner learns why
  const again = await request.post(`${API}/api/auth/signup`, { data: { company: 'X', name: 'X', email: admin } });
  expect(again.status()).toBe(202);
  expect(inbox.at(-1)!.body).toContain('You already have an account');

  // Invite a colleague: the link is in the email, not on screen
  await page.goto('/settings');
  await page.getByLabel('Email', { exact: true }).fill(colleague);
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByText(`Invitation sent to ${colleague}`)).toBeVisible();
  await expect(page.getByLabel(/^Invitation link for/)).toHaveCount(0);
  const other = await (await browser.newContext()).newPage();
  await withEmail(other);
  await follow(other, await linkFor(colleague, 'join'));
  await other.getByLabel('Your name').fill('Sam Sales');
  await other.getByLabel(/^Password/).fill(PASSWORD);
  await other.getByRole('button', { name: 'Join' }).click();
  await expect(other.getByRole('button', { name: 'Account: Sam Sales' })).toBeVisible();

  // Forgotten password: the new one works, the old one and the old session do not
  const reset = await (await browser.newContext()).newPage();
  await withEmail(reset);
  await reset.goto('/');
  await reset.getByRole('link', { name: 'Forgot your password?' }).click();
  await reset.getByLabel('Email').fill(admin);
  await reset.getByRole('button', { name: 'Send the link' }).click();
  await expect(reset.getByText(/is on its way/)).toBeVisible();
  const resetLink = await linkFor(admin, 'reset-password');
  await follow(reset, resetLink);
  await reset.getByLabel(/^New password/).fill('another-long-password');
  await reset.getByRole('button', { name: 'Save and sign in' }).click();
  await expect(reset.getByRole('button', { name: 'Account: Gail Gamma' })).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  const login = (password: string) => request.post(`${API}/api/auth/login`, { data: { email: admin, password } });
  expect((await login(PASSWORD)).status()).toBe(401);
  expect((await login('another-long-password')).status()).toBe(200);
  expect((await request.post(`${API}/api/auth/password/reset`, { data: { token: resetLink.split('#')[1], password: PASSWORD } })).status()).toBe(404);

  // An address nobody has gets the same answer and no email
  const count = inbox.length;
  expect((await request.post(`${API}/api/auth/password/forgot`, { data: { email: `nobody-${stamp}@e2e.invalid` } })).status()).toBe(202);
  await reset.waitForTimeout(500);
  expect(inbox.length).toBe(count);
});

test('someone who joined with a passed-on link confirms the address later', async ({ browser, request }) => {
  const stamp = Date.now();
  const page = await (await browser.newContext()).newPage();
  await withEmail(page);
  const post = async (path: string, data: object, session?: string) =>
    (await request.post(`${API}/api/auth/${path}`, { data, headers: session ? { Authorization: `Bearer ${session}` } : {} })).json();
  const admin = `delta-${stamp}@e2e.invalid`;
  await post('signup', { company: 'Delta', name: 'Dee', email: admin });
  const { token: session } = await post('signup/confirm', { token: (await linkFor(admin, 'confirm-signup')).split('#')[1], company: 'Delta', name: 'Dee', password: PASSWORD });
  const email = `later-${stamp}@e2e.invalid`;
  const invite = await post('invites', { email, role: 'sales', send_email: false }, session);

  await page.goto(`/join/${invite.token}`);
  await page.getByLabel('Your name').fill('Lee Later');
  await page.getByLabel(/^Password/).fill(PASSWORD);
  await page.getByRole('button', { name: 'Join' }).click();
  await page.getByRole('button', { name: 'Send me a link' }).click();
  await expect(page.getByText(/^We sent a link to/)).toBeVisible();
  await follow(page, await linkFor(email, 'verify-email'));
  await page.getByRole('button', { name: 'Confirm my address' }).click();
  await page.getByRole('link', { name: 'Go to your projects' }).click();
  await expect(page.getByRole('button', { name: 'Account: Lee Later' })).toBeVisible();
  await expect(page.getByText(/^Confirm that/)).toHaveCount(0);
});
