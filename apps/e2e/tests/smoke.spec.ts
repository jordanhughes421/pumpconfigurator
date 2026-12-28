// Every main screen opens without an error, on a desktop and on a phone.
import { test, expect, createProject, addPump, uniqueName } from './fixtures';

test('project list, catalog, geometry and quotes open', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /^projects$/i, level: 1 })).toBeVisible();

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Catalog' }).click();
  await expect(page).toHaveURL(/\/catalog/);
  await expect(page.getByText(/SAMPLE/).first()).toBeVisible();

  // Engineering is in the main menu in Full detail, with Geometry and Sales requests inside
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Engineering/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^Menu/ }).click();
  await page.getByRole('menuitemradio', { name: /Full detail/ }).click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Engineering/ }).click();
  const tabs = page.getByRole('navigation', { name: 'Engineering' });
  await tabs.getByRole('link', { name: /^Sales requests/ }).click();
  await expect(page.getByRole('heading', { name: 'Sales requests', level: 1 })).toBeVisible();
  await tabs.getByRole('link', { name: 'Geometry' }).click();
  await expect(page).toHaveURL(/\/geometry/);
  await expect(page.locator('main')).not.toBeEmpty();

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Quotes' }).click();
  await expect(page).toHaveURL(/\/quotes/);
  await expect(page.locator('main')).not.toBeEmpty();
});

test('units toggle switches every value between SI and US', async ({ page }) => {
  await createProject(page, uniqueName('E2E units'));
  await page.getByRole('button', { name: /^add (pump|the first pump)$/i }).first().click();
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
    ['/system', 'System analysis'],
    ['/datasheet', 'Pump data sheet'],
    ['/bom', 'Bill of materials'],
    ['/life-cycle', /life cycle cost/i],
  ] as const) {
    await page.goto(base + path);
    await expect(page.getByRole('article').getByText(text).first()).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Pages for this pump' })).toBeVisible();
  }

  await page.goto(base.replace(/\/configure\/.*/, '/summary'));
  await expect(page.locator('main')).toContainText(/150\.0/);
});

test('global search finds a pump model', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('banner').getByRole('button', { name: 'Search' }).click();
  const dialog = page.getByRole('dialog', { name: 'Search' });
  await dialog.getByRole('combobox', { name: 'Search the app' }).fill('OH1');
  await expect(dialog.getByRole('option').filter({ hasText: /OH1/ }).first()).toBeVisible();
});

test('geometry: similar designs search leads to the scaling screen', async ({ page }) => {
  await page.goto('/geometry');
  await page.getByRole('link', { name: 'Find a similar design' }).click();
  await expect(page).toHaveURL(/\/geometry\/similar/);
  await page.getByLabel('Flow (m³/h)').fill('250');
  await page.getByLabel('Head (m)').fill('60');
  await expect(page.getByText(/close match/)).toBeVisible();
  await expect(page.getByText('Fits by scaling').first()).toBeVisible();

  await page.getByRole('link', { name: 'Scale to this size' }).first().click();
  await expect(page).toHaveURL(/\/scale\?factor=/);
  await expect(page.getByRole('heading', { name: 'Scale to a new size' })).toBeVisible();
  await expect(page.getByText('What will be created')).toBeVisible();
});
