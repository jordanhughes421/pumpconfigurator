// Error monitoring: a problem in the web app is recorded, shown under Settings,
// can be resolved, and comes back when it happens again. A crashed screen shows a
// way on instead of a blank page.
import { test, expect, uniqueName } from './fixtures';

const API = process.env.E2E_API_URL || 'http://localhost:3001';

/** Raise an error the way the browser does for an uncaught one, without failing the test's own page error check. */
async function raise(page: import('@playwright/test').Page, message: string) {
  const reported = page.waitForResponse(r => r.url().endsWith('/api/errors/report'));
  await page.evaluate(m => {
    const error = new Error(m);
    window.dispatchEvent(new ErrorEvent('error', { error, message: m }));
  }, message);
  expect((await reported).status()).toBe(204);
}

test('a web app error is listed in Settings, resolved, and comes back', async ({ page }) => {
  const message = uniqueName('E2E problem');
  await page.goto('/settings');
  const panel = page.locator('#problems');
  await expect(panel.getByRole('heading', { name: 'Problems on the live site' })).toBeVisible();

  await raise(page, message);
  await panel.getByRole('button', { name: 'Refresh' }).click();
  const row = panel.getByRole('listitem').filter({ hasText: message });
  await expect(row).toContainText('Web app, /settings. Happened once');
  // The header menu and its Settings link carry the count
  await page.getByRole('button', { name: /^Menu, \d+ open problem/ }).click();
  await expect(page.getByRole('menu', { name: 'Menu' }).getByRole('menuitem', { name: /Settings.*open problem/ })).toBeVisible();
  await page.keyboard.press('Escape');

  await row.getByRole('button', { name: 'Mark resolved' }).click();
  await expect(row).toHaveCount(0);
  await panel.getByRole('button', { name: /^Resolved/ }).click();
  await expect(row).toBeVisible();

  // The same error after a reload reopens the problem with a count of two
  await page.reload();
  await raise(page, message);
  await panel.getByRole('button', { name: 'Refresh' }).click();
  await expect(row).toContainText('2 times');

  await row.getByRole('button', { name: 'Mark resolved' }).click();
  await expect(row).toHaveCount(0);
});

test('a screen that crashes shows a way on and reports the problem', async ({ page, request }) => {
  // A project without its fields makes the project list fail while drawing
  await page.route(`${API}/api/projects`, route => route.fulfill({ json: [{ id: 'broken', name: 'Broken' }] }));
  const reported = page.waitForRequest(r => r.url().endsWith('/api/errors/report'));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'This screen ran into a problem' })).toBeVisible();
  const body = (await reported).postDataJSON() as { message: string; stack: string };
  expect(body.message).toBeTruthy();
  expect(body.stack).toContain('Component stack');

  // The rest of the app still works
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Catalog' }).click();
  await expect(page).toHaveURL(/\/catalog/);
  await expect(page.getByRole('heading', { name: 'This screen ran into a problem' })).toHaveCount(0);

  // Leave the list clean for the other tests
  const open = await (await request.get(`${API}/api/errors?status=open`)).json() as { errors: { id: string; message: string }[] };
  for (const e of open.errors.filter(e => e.message === body.message)) {
    await request.put(`${API}/api/errors/${e.id}`, { data: { resolved: true } });
  }
});
