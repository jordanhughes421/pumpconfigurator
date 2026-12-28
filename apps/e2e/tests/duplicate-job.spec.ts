// Duplicating a job or a pump: one click, named "(copy)", independent of the original,
// with nothing that was quoted, and open at the duty point.
import { test, expect, createProject, addPump, uniqueName } from './fixtures';

test('a job is duplicated in one click with its pumps and without its quotes', async ({ page }) => {
  const name = uniqueName('E2E duplicate');
  const projectId = await createProject(page, name);
  await addPump(page);
  await page.goto(`/projects/${projectId}`);
  await page.getByRole('button', { name: /^new quote$/i }).click();
  await page.waitForURL(/\/quotes\/[0-9a-f-]{36}/);

  await page.goto(`/projects/${projectId}`);
  await page.getByRole('button', { name: 'More for this job' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate job' }).click();

  await page.waitForURL(url => /\/projects\/[0-9a-f-]{36}$/.test(url.pathname) && !url.pathname.endsWith(projectId));
  await expect(page.getByRole('heading', { name: `${name} (copy)`, level: 1 })).toBeVisible();
  await expect(page.getByText('Pumps (1)')).toBeVisible();
  await expect(page.getByText(`This is a copy of ${name}.`)).toBeVisible();
  const copyId = page.url().split('/projects/')[1];
  const quotes = await (await page.request.get(`http://localhost:3001/api/quotes?projectId=${copyId}`)).json();
  expect(quotes.quotes).toEqual([]);

  await page.getByRole('button', { name: 'More for this job' }).click();
  await page.getByRole('menuitem', { name: 'Rename project' }).click();
  await page.getByLabel('Project name').fill(`${name} phase 2`);
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('heading', { name: `${name} phase 2`, level: 1 })).toBeVisible();
});

test('a pump is duplicated and opens ready for a new duty, leaving the original alone', async ({ page }) => {
  const projectId = await createProject(page, uniqueName('E2E duplicate pump'));
  await addPump(page, '100', '50');
  const originalId = page.url().match(/configure\/([0-9a-f-]{36})/)![1];
  const read = async (id: string) => (await page.request.get(`http://localhost:3001/api/configurations/${id}`)).json();
  await expect.poll(async () => (await read(originalId)).validationStatus).not.toBe('pending');
  await page.request.put(`http://localhost:3001/api/configurations/${originalId}`, { data: { tag_number: 'P-7' } });
  const original = await read(originalId);

  await page.goto(`/projects/${projectId}`);
  await page.getByRole('button', { name: 'More for P-7' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await page.waitForURL(url => /\/configure\/[0-9a-f-]{36}$/.test(url.pathname) && !url.pathname.endsWith(originalId));
  const copyId = page.url().match(/configure\/([0-9a-f-]{36})/)![1];
  await expect(page.getByRole('button', { name: 'P-7 (copy)' }).first()).toBeVisible();
  const copy = await read(copyId);
  expect(copy.validationStatus).toBe(original.validationStatus);
  expect(copy.materialSelections.length).toBe(original.materialSelections.length);

  const form = page.getByRole('form', { name: 'Duty point' });
  await form.getByLabel(/^Flow/).fill('90');
  await form.getByLabel(/^Head/).fill('45');
  await form.getByRole('button', { name: 'Save duty point' }).click();
  await expect(form).toBeHidden();
  await expect(page.getByText(/90\.0 .*at 45\.0 m/).first()).toBeVisible();
  // The impeller is trimmed again for the new duty
  await expect.poll(async () => { const c = await read(copyId); return c.impellerTrimMm !== null && c.impellerTrimMm !== original.impellerTrimMm; }).toBe(true);

  const after = await read(originalId);
  expect([after.dutyFlowM3h, after.dutyHeadM, after.impellerTrimMm]).toEqual([original.dutyFlowM3h, original.dutyHeadM, original.impellerTrimMm]);
});
