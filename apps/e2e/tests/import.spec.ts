// Bulk import from a spreadsheet: template download, preview with row problems,
// and a save that only adds and updates.
import { test, expect, uniqueName } from './fixtures';

const csv = (rows: string[][]) => Buffer.from(rows.map(r => r.join(',')).join('\n'), 'utf8');

test('materials import previews each row, reports problems and saves the good rows', async ({ page }) => {
  const code = `E2E_${Date.now().toString(36).toUpperCase()}`;
  await page.goto('/catalog');
  await page.getByRole('navigation', { name: 'Catalog sections' }).getByRole('link', { name: 'Materials', exact: true }).click();
  await page.getByRole('link', { name: /import from excel/i }).click();
  await expect(page.getByRole('group', { name: 'What to import' }).getByRole('button', { name: 'Materials' })).toHaveAttribute('aria-pressed', 'true');

  // The current data downloads as a workbook
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /download current materials \(excel\)/i }).click();
  expect((await download).suggestedFilename()).toBe('materials-current.xlsx');

  await page.getByLabel(/choose a file/i).setInputFiles({
    name: 'materials.csv',
    mimeType: 'text/csv',
    buffer: csv([
      ['Material code', 'Name', 'Group', 'Max temperature (°C)', 'Shelf'],
      [code, 'E2E test alloy', 'SS Austenitic', '425', 'B4'],
      [`${code}_BAD`, 'No group given', '', 'hot', ''],
    ]),
  });

  await expect(page.getByText(/2 rows read: 1 new, 0 changed, 0 with no change, 1 with problems/)).toBeVisible();
  await expect(page.getByText(/Ignored column.*Shelf/)).toBeVisible();
  await expect(page.getByText('Max temperature (°C) must be a number, not "hot"')).toBeVisible();
  await expect(page.getByText('Group is required for a new material')).toBeVisible();

  // Problems block the import until they are left out on purpose
  const importButton = page.getByRole('button', { name: /^import 1 row$/i });
  await expect(importButton).toBeDisabled();
  await page.getByLabel(/leave out the 1 row with problems/i).check();
  await importButton.click();
  await expect(page.getByText(/Imported: 1 added, 0 updated\. 1 row with problems left out\./)).toBeVisible();

  // The material is in the catalog
  await page.getByRole('link', { name: 'See the materials' }).click();
  await page.getByPlaceholder(/search/i).first().fill(code);
  await expect(page.getByText('E2E test alloy').filter({ visible: true }).first()).toBeVisible();

  // Loading the same row again changes nothing
  await page.getByRole('link', { name: /import from excel/i }).click();
  await page.getByLabel(/choose a file/i).setInputFiles({
    name: 'materials.csv', mimeType: 'text/csv',
    buffer: csv([['material_code', 'common_name', 'material_group'], [code, 'E2E test alloy', 'ss_austenitic']]),
  });
  await expect(page.getByText(/1 row read: 0 new, 0 changed, 1 with no change/)).toBeVisible();
  await expect(page.getByRole('button', { name: /nothing to import/i })).toBeDisabled();
});

test('drives import adds a drive that then shows in the catalog', async ({ page }) => {
  const model = `E2E-VFD-${Date.now().toString(36).toUpperCase()}`;
  await page.goto('/catalog');
  await page.getByRole('navigation', { name: 'Catalog sections' }).getByRole('link', { name: 'Drives', exact: true }).click();
  await expect(page.getByText(/\d+ drives?$/)).toBeVisible();
  await page.getByRole('link', { name: /import from excel/i }).click();
  await expect(page.getByRole('group', { name: 'What to import' }).getByRole('button', { name: 'Drives' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByLabel(/choose a file/i).setInputFiles({
    name: 'drives.csv',
    mimeType: 'text/csv',
    buffer: csv([
      ['Model number', 'Manufacturer', 'Power (kW)', 'Output current (A)', 'Voltage', 'Enclosure', 'Bypass'],
      [model, 'E2E Drives', '37', '65', '480V', 'NEMA 12', 'yes'],
      [`${model}-BAD`, 'E2E Drives', '45', '', '480V', 'NEMA 1', 'no'],
    ]),
  });
  await expect(page.getByText(/2 rows read: 1 new, 0 changed, 0 with no change, 1 with problems/)).toBeVisible();
  await expect(page.getByText('Output current (A) is required for a new drive')).toBeVisible();
  await page.getByLabel(/leave out the 1 row with problems/i).check();
  await page.getByRole('button', { name: /^import 1 row$/i }).click();
  await expect(page.getByText(/Imported: 1 added, 0 updated\. 1 row with problems left out\./)).toBeVisible();

  await page.getByRole('link', { name: 'See the drives' }).click();
  await page.getByRole('searchbox', { name: 'Search drives' }).fill(model);
  await expect(page.getByText(model).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText('Bypass', { exact: true }).filter({ visible: true }).first()).toBeVisible();
});

test('prices import loads a price book from its own download', async ({ page, request }) => {
  const api = process.env.E2E_API_URL || 'http://localhost:3001';
  const name = uniqueName('E2E prices');
  const created = await request.post(`${api}/api/price-books`, { data: { name } });
  const bookId = (await created.json()).book.id as string;

  try {
    await page.goto('/catalog');
    await page.getByRole('navigation', { name: 'Catalog sections' }).getByRole('link', { name: 'Import', exact: true }).click();
    await page.getByRole('group', { name: 'What to import' }).getByRole('button', { name: 'Prices' }).click();
    await page.getByLabel('Price book to load into').selectOption(bookId);

    // Fill in two prices in the downloaded list and load it back
    const file = await request.get(`${api}/api/import/prices/template?format=csv&filled=1&book_id=${bookId}`);
    const lines = (await file.text()).replace(/^﻿/, '').trim().split(/\r?\n/);
    const priced = lines.map((line, i) => (i === 1 || i === 2 ? line.replace(/,,,,([^,]*)$/, `,${1000 * i}.5,${600 * i},6,$1`) : line));
    await page.getByLabel(/choose a file/i).setInputFiles({ name: 'prices.csv', mimeType: 'text/csv', buffer: Buffer.from(priced.join('\n'), 'utf8') });

    await expect(page.getByText(new RegExp(`${lines.length - 1} rows read: 2 new, 0 changed, 0 with no change, ${lines.length - 3} skipped`))).toBeVisible();
    await page.getByRole('button', { name: /^import 2 rows$/i }).click();
    await expect(page.getByText(/Imported: 2 added, 0 updated\./)).toBeVisible();

    const book = await (await request.get(`${api}/api/price-books/${bookId}`)).json();
    expect(book.book.entries).toBe(2);
    expect(book.items.filter((i: { price: number | null }) => i.price !== null).map((i: { price: number }) => i.price).sort()).toEqual([1000.5, 2000.5]);
  } finally {
    await request.delete(`${api}/api/price-books/${bookId}`);
  }
});

test('pumps import adds a family, model and sizes that selection then finds', async ({ page }) => {
  const tag = Date.now().toString(36).toUpperCase();
  const model = `E2E-${tag}`;
  await page.goto('/catalog');
  await page.getByRole('link', { name: /import from excel/i }).click();
  await expect(page.getByRole('group', { name: 'What to import' }).getByRole('button', { name: 'Pumps' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByLabel(/choose a file/i).setInputFiles({
    name: 'pumps.csv', mimeType: 'text/csv',
    buffer: csv([
      ['Family', 'Pump type', 'Model', 'Size', 'Impeller diameter (mm)', 'Rated flow (m³/h)', 'Rated head (m)', 'Rated efficiency (%)', 'Rated NPSHr (m)', 'Min flow (m³/h)', 'Max flow (m³/h)', 'Model max impeller (mm)', 'Model min impeller (mm)', 'Model rated speed (rpm)'],
      [`E2E family ${tag}`, 'OH2', model, `${model}/400`, '400', '7777', '61', '80', '3', '6000', '9000', '420', '360', '1180'],
      [`E2E family ${tag}`, 'OH2', model, `${model}/410`, '410', '7900', '64', '81', '3', '6000', '9200', '', '', ''],
      [`E2E family ${tag}`, 'OH2', model, `${model}/500`, '500', '8000', '70', '', '', '', '', '', '', ''],
    ]),
  });
  await expect(page.getByText(/3 rows read: 2 new, 0 changed, 0 with no change, 1 with problems/)).toBeVisible();
  await expect(page.getByText(/Impeller diameter 500 mm is outside the model range 360 to 420 mm/)).toBeVisible();
  await page.getByLabel(/leave out the 1 row with problems/i).check();
  await page.getByRole('button', { name: /^import 2 rows$/i }).click();
  await expect(page.getByText(/Imported: 2 added, 0 updated/)).toBeVisible();

  // The new sizes are offered for a duty point inside their range
  const projectName = uniqueName('E2E imported pump');
  await page.goto('/');
  await page.getByRole('button', { name: /^new project$/i }).first().click();
  await page.getByPlaceholder('Project name', { exact: true }).fill(projectName);
  await page.getByRole('button', { name: /^create( project)?$/i }).click();
  await page.getByRole('button', { name: /^add (pump|the first pump)$/i }).first().click();
  await page.getByLabel(/^Flow/).fill('7777');
  await page.getByLabel(/^Head/).fill('60');
  await page.getByRole('button', { name: /^search pumps$/i }).click();
  await expect(page.getByText(model).filter({ visible: true }).first()).toBeVisible();
});
