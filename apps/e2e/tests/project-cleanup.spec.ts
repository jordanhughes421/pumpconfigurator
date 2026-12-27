// Archiving and deleting projects, and the bill of materials on a phone.
import { test, expect, createProject, addPump, uniqueName } from './fixtures';

const more = 'More for this job';

test('a project is archived, found again, restored and deleted', async ({ page }) => {
  const name = uniqueName('E2E archive');
  const projectId = await createProject(page, name);

  await page.getByRole('button', { name: more }).click();
  await page.getByRole('menuitem', { name: 'Archive project' }).click();
  await expect(page.getByText('This project is archived.')).toBeVisible();

  await page.goto('/');
  await expect(page.getByRole('button', { name: /^Show \d+ archived project/ })).toBeVisible();
  await expect(page.getByRole('button', { name: new RegExp(name) })).toHaveCount(0);
  await page.getByRole('button', { name: /^Show \d+ archived project/ }).click();
  await page.getByRole('button', { name: new RegExp(name) }).click();

  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByText('This project is archived.')).toHaveCount(0);

  await page.getByRole('button', { name: more }).click();
  await page.getByRole('menuitem', { name: 'Delete project' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete project' }).click();
  await expect(page.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible();
  expect((await page.request.get(`${process.env.E2E_API_URL || 'http://localhost:3001'}/api/projects/${projectId}`)).status()).toBe(404);
});

test('a project with an issued quote can only be archived', async ({ page }) => {
  const api = process.env.E2E_API_URL || 'http://localhost:3001';
  const projectId = await createProject(page, uniqueName('E2E issued'));
  await addPump(page);
  const quote = await (await page.request.post(`${api}/api/quotes`, { data: { project_id: projectId } })).json();
  const id = quote.id ?? quote.quote?.id;
  // A quote that left draft counts as issued, whatever the checks say about its pump
  expect((await page.request.put(`${api}/api/quotes/${id}`, { data: { status: 'lost' } })).ok()).toBeTruthy();

  await page.goto(`/projects/${projectId}`);
  await page.getByRole('button', { name: more }).click();
  await page.getByRole('menuitem', { name: 'Delete project' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'cannot be deleted' })).toBeVisible();
  expect((await page.request.delete(`${api}/api/projects/${projectId}`)).status()).toBe(409);
  await page.getByRole('button', { name: 'Archive it instead' }).click();
  await expect(page.getByText('This project is archived.')).toBeVisible();
});

test('the bill of materials fits a phone', async ({ page }) => {
  await createProject(page, uniqueName('E2E phone bom'));
  await addPump(page);
  const base = page.url().split('?')[0];
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/bom`);
  const table = page.getByRole('article').getByRole('table').first();
  await expect(table.getByRole('row').nth(1)).toBeVisible();
  // Nothing in the table reaches past its frame
  expect(await table.evaluate(t => t.parentElement!.scrollWidth - t.parentElement!.clientWidth)).toBeLessThanOrEqual(0);
});
