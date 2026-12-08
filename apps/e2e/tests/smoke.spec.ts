// Every main screen opens without an error, on a desktop and on a phone.
import { test, expect, createProject, addPump, uniqueName } from './fixtures';

test('project list, catalog, geometry and quotes open', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Projects', level: 2 })).toBeVisible();

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Catalog' }).click();
  await expect(page).toHaveURL(/\/catalog/);
  await expect(page.getByText(/SAMPLE/).first()).toBeVisible();

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Geometry' }).click();
  await expect(page).toHaveURL(/\/geometry/);
  await expect(page.locator('main')).not.toBeEmpty();

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Quotes' }).click();
  await expect(page).toHaveURL(/\/quotes/);
  await expect(page.locator('main')).not.toBeEmpty();
});

test('units toggle switches every value between SI and US', async ({ page }) => {
  await createProject(page, uniqueName('E2E units'));
  await page.getByRole('button', { name: /^Add (Pump|the first pump)$/ }).first().click();
  await expect(page.getByLabel('Flow (m³/h)')).toHaveValue('100');

  await page.getByRole('group', { name: 'Display units' }).getByRole('button', { name: 'US' }).click();
  await expect(page.getByLabel('Flow (gpm)')).toBeVisible();
  await expect(page.getByLabel('Head (ft)')).toBeVisible();
  // 100 m3/h is about 440 gpm
  const gpm = Number(await page.getByLabel('Flow (gpm)').inputValue());
  expect(gpm).toBeGreaterThan(435);
  expect(gpm).toBeLessThan(445);

  await page.getByRole('group', { name: 'Display units' }).getByRole('button', { name: 'SI' }).click();
  await expect(page.getByLabel('Flow (m³/h)')).toHaveValue('100');
});

test('a pump opens on every page of the flow', async ({ page }) => {
  await createProject(page, uniqueName('E2E pages'));
  await addPump(page);
  const base = page.url().split('?')[0];
  await expect(page.getByRole('img', { name: /Pump performance curves/ })).toBeVisible();

  for (const [path, text] of [
    ['/datasheet', 'Pump data sheet'],
    ['/bom', 'Bill of materials'],
    ['/life-cycle', /life cycle cost/i],
  ] as const) {
    await page.goto(base + path);
    await expect(page.getByRole('article').getByText(text).first()).toBeVisible();
  }

  await page.goto(base.replace(/\/configure\/.*/, '/summary'));
  await expect(page.locator('main')).toContainText(/100\.0/);
});

test('global search finds a pump model', async ({ page }) => {
  await page.goto('/');
  const search = page.getByRole('searchbox').or(page.getByRole('combobox', { name: /search/i })).or(page.getByPlaceholder(/search/i)).first();
  if (!(await search.isVisible())) await page.getByRole('button', { name: /search/i }).first().click();
  await search.fill('OH1');
  await expect(page.getByText(/SAMPLE.*OH1/).first()).toBeVisible();
});
