import { test, expect, uniqueName } from './fixtures';

/** Up to three search results side by side, with nothing left blank or guessed. */
test('compare three pumps, without NPSH available, and select one', async ({ page, request }) => {
  const api = process.env.E2E_API_URL ?? 'http://localhost:3001';
  const res = await request.post(`${api}/api/projects`, { data: { name: uniqueName('Compare'), certifications: ['NSF61'] } });
  const { id } = await res.json();

  await page.goto(`/projects/${id}/select`);
  await page.getByLabel(/^Flow/).fill('120');
  await page.getByLabel(/^Head/).fill('45');
  await page.getByRole('button', { name: /^search pumps$/i }).click();

  const ticks = page.getByRole('checkbox', { name: 'Compare' }).filter({ visible: true });
  await ticks.nth(0).check();
  await expect(page.getByText('1 pump ticked. Tick another to compare.')).toBeVisible();
  const panel = page.getByRole('region', { name: 'Comparison' });
  await expect(panel).toHaveCount(0);
  await ticks.nth(1).check();
  await ticks.nth(2).check();
  // Three is the most: the other boxes are off
  await expect(ticks.nth(3)).toBeDisabled();
  const bar = page.getByRole('button', { name: 'See comparison' });
  await page.getByRole('button', { name: 'Select', exact: true }).filter({ visible: true }).last().scrollIntoViewIfNeeded();
  await bar.click();
  await expect(panel).toBeInViewport();
  await expect(bar).toHaveCount(0);

  const row = (name: string) => panel.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) }).filter({ visible: true });
  await expect(row('Efficiency at duty').getByRole('cell')).toHaveCount(3);
  await expect(row('Motor').getByRole('cell').first()).toContainText('rpm');
  await expect(row('Casing material').getByRole('cell').first()).not.toContainText(/Loading|Could not/);
  await expect(row('Price with motor').getByRole('cell').first()).toContainText(/No price yet|\d/);
  await expect(row('NPSH margin').getByRole('cell').first()).toContainText(/ m/);
  await expect(panel.getByText(/Best on one row is not automatically\s+the right pump/)).toBeVisible();

  // Without NPSH available the margin says so, and no pump is called a clean fit
  await page.getByLabel(/^NPSH available/).fill('');
  await page.getByRole('button', { name: /^search pumps$/i }).click();
  await expect(page.getByRole('heading', { name: /^Marginal fits/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Recommended/ })).toHaveCount(0);
  await ticks.nth(0).check();
  await ticks.nth(1).check();
  await expect(row('NPSH margin').getByRole('cell')).toHaveText(['NPSHA not given', 'NPSHA not given']);

  // It stays empty on the next visit, and the pump can still be selected
  await page.reload();
  await expect(page.getByLabel(/^NPSH available/)).toHaveValue('');
  await ticks.nth(0).check();
  await ticks.nth(1).check();
  await panel.getByRole('button', { name: /^Select / }).first().click();
  await page.waitForURL(/\/configure\/[0-9a-f-]{36}/);
  await expect(page.getByText('No NPSHa entered')).toBeVisible();
});
