// Custom pump types: made from a standard HI type, with their own parts, and offered
// to families once they have a parts list.
import { test, expect } from './fixtures';

test('a custom pump type copies its base parts, takes a new part and is offered to families', async ({ page }) => {
  const suffix = Date.now().toString(36).slice(-5).toUpperCase().replace(/[^A-Z0-9]/g, 'X');
  const code = `OH1-${suffix}`;

  await page.goto('/catalog');
  // A set-up tab: under More in the Simple view
  await page.getByRole('button', { name: /^More ▾|^More$/ }).click();
  await page.getByRole('menuitem', { name: 'Pump types' }).click();
  await page.getByRole('button', { name: /^new custom type$/i }).click();
  await page.getByLabel('Short code').fill(suffix);
  await page.getByLabel('Name').fill('E2E magnetic drive');
  await page.getByRole('button', { name: /^create type$/i }).click();

  const card = page.getByTestId(`pump-type-${code}`);
  await expect(card.getByText('Custom', { exact: true })).toBeVisible();
  await expect(card.getByText('based on OH1')).toBeVisible();
  await card.getByLabel('Add a part').fill('Containment shell');
  await card.getByRole('button', { name: /^add part$/i }).click();
  await expect(card.getByLabel('Part name').last()).toHaveValue('Containment shell');

  // The standard types stay locked
  await page.getByTestId('pump-type-OH1').getByRole('button').first().click();
  await expect(page.getByText(/its parts list is fixed/i)).toBeVisible();

  await page.getByRole('navigation', { name: 'Catalog sections' }).getByRole('link', { name: /^pumps$/i }).click();
  await page.getByRole('button', { name: /^new family$/i }).click();
  await expect(page.getByLabel('Pump type').locator(`option[value="${code}"]`)).toHaveCount(1);
});
