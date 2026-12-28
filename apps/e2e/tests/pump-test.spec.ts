// Shop test results of a pump: paste readings, see the verdict, save with a
// serial number, find it again on the data sheet.
import { test, expect, createProject, addPump, uniqueName } from './fixtures';

test('enter a shop test, save it and see it on the data sheet', async ({ page }) => {
  await createProject(page, uniqueName('E2E test results'));
  await addPump(page, '100', '50');
  const configUrl = page.url().split('?')[0];

  await page.getByRole('navigation', { name: 'Pages for this pump' }).getByRole('button', { name: /More/ }).click();
  await page.getByRole('menu', { name: 'More pages for this pump' }).getByRole('menuitem', { name: 'Test results' }).click();
  await page.waitForURL(/\/test/);
  await expect(page.getByRole('heading', { name: 'Shop test of this pump' })).toBeVisible();
  await expect(page.getByTestId('test-empty')).toBeVisible();

  // Too few readings: no verdict, and the sheet says why.
  const readings = page.getByRole('textbox', { name: 'Test readings' });
  await readings.fill('Flow\tHead\tPower\tSpeed\n60\t58\t14\t1780\n100\t50\t18\t1780');
  await expect(page.getByText('2 readings read')).toBeVisible();
  await expect(page.getByTestId('test-verdict')).toContainText('No verdict yet');

  // A full test, headings in another order, one bad line.
  await readings.fill([
    'Speed (rpm),Flow,Head,Power',
    '1780,0,62,7', '1780,40,60,11', '1780,70,56,14.5', '1780,100,50,17.5', 'x,y,z,w', '1780,120,44,19', '1780,140,37,20',
  ].join('\n'));
  await expect(page.getByText(/6 readings read; line 6 left out/)).toBeVisible();
  await expect(page.getByTestId('test-verdict')).toContainText(/^(Pass|Fail), grade 2B/);
  await expect(page.getByRole('cell', { name: /^Head at 100/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /^Test readings over the published curve/ })).toBeVisible();

  // The grade changes the verdict line at once.
  await page.getByLabel('Acceptance grade').selectOption('3B');
  await expect(page.getByTestId('test-verdict')).toContainText('grade 3B');

  const serial = `SN-${Date.now().toString(36)}`;
  await page.getByLabel('Serial number').fill(serial);
  await page.getByRole('button', { name: 'Save test' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();

  // Saved with the pump: there after a reload, and named on the data sheet.
  await page.reload();
  await expect(page.getByLabel('Serial number')).toHaveValue(serial);
  await expect(page.getByTestId('test-verdict')).toContainText('grade 3B');
  await page.goto(`${configUrl}/datasheet`);
  await expect(page.getByText(`Serial number ${serial}`, { exact: false })).toBeVisible();
  await page.getByRole('link', { name: 'Open the test results' }).click();
  await expect(page.getByLabel('Serial number')).toHaveValue(serial);

  // Delete it again.
  await page.getByRole('button', { name: 'Delete this test' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByTestId('test-empty')).toBeVisible();
});
