// Two-step sign-in: set up with an authenticator app, sign in with a code or a backup code,
// require it for the company, and let a colleague who lost their phone back in.
// Runs against the API with sign-in on (port 3002).
import { createHmac } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const API = 'http://localhost:3002';
const PASSWORD = 'a-long-test-password';

/** What an authenticator app shows, `ahead` periods of 30 seconds from now. */
function appCode(secret: string, ahead = 0): string {
  const bits = [...secret].map(c => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map(b => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + ahead));
  const mac = createHmac('sha1', key).update(counter).digest();
  return String((mac.readUInt32BE(mac[19] & 0xf) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

async function setUp(page: Page): Promise<{ secret: string; codes: string[] }> {
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('img', { name: /^QR code/ })).toBeVisible();
  const link = await page.getByRole('link', { name: /authenticator app/ }).getAttribute('href');
  const secret = new URL(link!).searchParams.get('secret')!;
  await page.getByLabel(/^6-digit code/).fill(appCode(secret));
  await page.getByRole('button', { name: 'Turn on' }).click();
  const list = page.getByRole('list', { name: 'Backup codes' }).getByRole('listitem');
  await expect(list).toHaveCount(10);
  const codes = await list.allInnerTexts();
  await page.getByRole('button', { name: 'I have saved them' }).click();
  return { secret, codes };
}

async function signIn(page: Page, email: string) {
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('a code is needed after the password, and a company can require it', async ({ browser, request }) => {
  const stamp = Date.now();
  const email = `two-step-${stamp}@e2e.invalid`;
  const colleague = `two-step-sales-${stamp}@e2e.invalid`;
  const open = async () => {
    const page = await (await browser.newContext()).newPage();
    await page.route('http://localhost:3001/**', route => route.continue({ url: route.request().url().replace(':3001', ':3002') }));
    return page;
  };
  const call = (method: 'post' | 'get' | 'delete', path: string, data?: object, session?: string) =>
    request[method](`${API}/api/${path}`, { data, headers: session ? { Authorization: `Bearer ${session}` } : {} });
  const { token } = await (await call('post', 'auth/signup', { company: 'Epsilon', name: 'Eve Epsilon', email, password: PASSWORD })).json();

  // Turn it on in Settings
  const page = await open();
  await signIn(page, email);
  await page.getByRole('button', { name: 'Account: Eve Epsilon' }).click();
  await page.getByRole('menuitem', { name: 'Two-step sign-in' }).click();
  await page.getByRole('button', { name: 'Set up two-step sign-in' }).click();
  const { secret, codes } = await setUp(page);
  await expect(page.getByText('10 backup codes left')).toBeVisible();
  // A browser that signed in with the password alone is signed out
  expect((await call('get', 'projects', undefined, token)).status()).toBe(401);

  // The password alone gives no session; a wrong or used code does not work, the next one does
  const login = (code?: string) => call('post', 'auth/login', { email, password: PASSWORD, code });
  expect(await (await login()).json()).toEqual({ two_step: true });
  expect((await login('000000')).status()).toBe(401);
  const again = await open();
  await signIn(again, email);
  await again.getByLabel('Code').fill(appCode(secret, 1));
  await again.getByRole('button', { name: 'Sign in' }).click();
  await expect(again.getByRole('button', { name: 'Account: Eve Epsilon' })).toBeVisible();
  expect((await login(appCode(secret, 1))).status()).toBe(401);
  // A backup code works once
  expect((await login(codes[0].toLowerCase())).status()).toBe(200);
  expect((await login(codes[0])).status()).toBe(401);

  // Required for everyone: a colleague sees nothing until it is set up
  await page.getByRole('checkbox', { name: /^Require it for everyone/ }).click();
  await page.getByRole('button', { name: 'Require it' }).click();
  await expect(page.getByRole('checkbox', { name: /^Require it for everyone/ })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Turn off', exact: true })).toHaveCount(0);
  const admin = (await (await login(codes[1])).json()).token as string;
  const invite = await (await call('post', 'auth/invites', { email: colleague, role: 'sales' }, admin)).json();
  const joined = await (await call('post', `auth/join/${invite.token}`, { name: 'Sol Sales', password: PASSWORD })).json();
  expect((await call('get', 'projects', undefined, joined.token)).status()).toBe(403);
  const other = await open();
  await signIn(other, colleague);
  await expect(other.getByRole('heading', { name: 'Set up two-step sign-in' })).toBeVisible();
  await setUp(other);
  await expect(other.getByRole('button', { name: 'Account: Sol Sales' })).toBeVisible();

  // The colleague loses the phone: the admin turns it off, and they set it up again
  await page.reload();
  const row = page.getByRole('list', { name: 'People' }).getByRole('listitem').filter({ hasText: colleague });
  await row.getByRole('button', { name: 'Password and two-step' }).click();
  await row.getByRole('button', { name: /^Turn off two-step/ }).click();
  await page.getByRole('button', { name: 'Turn off', exact: true }).click();
  await expect(row.getByText('two-step on')).toHaveCount(0);
  expect((await call('delete', `auth/users/${joined.user.id}/two-step`, undefined, joined.token)).status()).toBe(401);
  await signIn(other, colleague);
  await expect(other.getByRole('heading', { name: 'Set up two-step sign-in' })).toBeVisible();
});
