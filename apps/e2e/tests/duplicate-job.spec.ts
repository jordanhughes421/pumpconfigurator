// Duplicating a job: a past project becomes the starting point for a similar one.
import { test, expect, createProject, addPump, uniqueName } from './fixtures';

test('a job is duplicated with its pumps and its quote as a new draft', async ({ page }) => {
  const name = uniqueName('E2E duplicate');
  const projectId = await createProject(page, name);
  await addPump(page);
  await page.goto(`/projects/${projectId}`);
  await page.getByRole('button', { name: /^new quote$/i }).click();
  await page.waitForURL(/\/quotes\/[0-9a-f-]{36}/);

  await page.goto(`/projects/${projectId}`);
  await page.getByRole('button', { name: 'More for this job' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate job' }).click();
  const panel = page.getByTestId('duplicate-job');
  await expect(panel.getByLabel('Name of the new project')).toHaveValue(`Copy of ${name}`);
  await panel.getByLabel('Name of the new project').fill(`${name} phase 2`);
  await panel.getByRole('button', { name: /^duplicate$/i }).click();

  await page.waitForURL(url => /\/projects\/[0-9a-f-]{36}$/.test(url.pathname) && !url.pathname.endsWith(projectId));
  await expect(page.getByRole('heading', { name: `${name} phase 2`, level: 2 })).toBeVisible();
  await expect(page.getByText('Pumps (1)')).toBeVisible();
  await expect(page.getByText(/^Draft$/i).first()).toBeVisible();
});
