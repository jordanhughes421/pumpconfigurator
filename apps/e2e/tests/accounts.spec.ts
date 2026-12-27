// Company accounts: sign up, invite a colleague, and stay apart from the other company.
// Runs against the API with sign-in on (port 3002); the web app itself is the same build.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const stamp = Date.now();
const PASSWORD = 'a-long-test-password';

async function signInOn(page: Page) {
  await page.route('http://localhost:3001/**', route => route.continue({ url: route.request().url().replace(':3001', ':3002') }));
}

async function signUp(page: Page, company: string, email: string) {
  await page.goto('/');
  await page.getByRole('link', { name: 'Create a company account' }).click();
  await page.getByLabel('Company').fill(company);
  await page.getByLabel('Your name').fill(`Admin of ${company}`);
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel(/^Password/).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('button', { name: `Account: Admin of ${company}` })).toBeVisible();
}

test('two companies sign up, one invites an engineer, and neither sees the other', async ({ browser }) => {
  const [a, b, c] = await Promise.all([1, 2, 3].map(async () => {
    const page = await (await browser.newContext()).newPage();
    await signInOn(page);
    return page;
  }));

  await signUp(a, 'Alpha Pumps', `alpha-${stamp}@e2e.invalid`);
  await signUp(b, 'Beta Pumps', `beta-${stamp}@e2e.invalid`);

  // Alpha makes a project; Beta neither lists it nor opens it by its address
  const made = await a.evaluate(async () => {
    const token = localStorage.getItem('magnum-opus.session');
    const r = await fetch('http://localhost:3001/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ name: 'Alpha secret job' }) });
    return r.json();
  });
  await a.goto('/');
  await expect(a.getByText('Alpha secret job')).toBeVisible();
  await b.goto('/');
  await expect(b.getByRole('button', { name: /^Account:/ })).toBeVisible();
  await expect(b.getByText('Alpha secret job')).toHaveCount(0);
  await b.goto(`/projects/${made.id}`);
  await expect(b.getByRole('button', { name: /^Account:/ })).toBeVisible();
  await expect(b.getByText('Alpha secret job')).toHaveCount(0);

  // Alpha invites an engineer, who lands in Alpha's library
  await a.goto('/settings');
  await a.getByLabel('Email', { exact: true }).fill(`eng-${stamp}@e2e.invalid`);
  await a.locator('form', { has: a.getByRole('button', { name: 'Create invitation link' }) }).getByLabel('Role').selectOption('engineering');
  await a.getByRole('button', { name: 'Create invitation link' }).click();
  const link = await a.getByLabel(/^Invitation link for/).inputValue();
  await c.goto(new URL(link).pathname);
  await expect(c.getByRole('heading', { name: 'Join Alpha Pumps' })).toBeVisible();
  await c.getByLabel('Your name').fill('Erin Engineer');
  await c.getByLabel(/^Password/).fill(PASSWORD);
  await c.getByRole('button', { name: 'Join' }).click();
  await expect(c.getByText('Alpha secret job')).toBeVisible();

  // Signing out asks for an account again
  await c.getByRole('button', { name: 'Account: Erin Engineer' }).click();
  await c.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(c.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});
