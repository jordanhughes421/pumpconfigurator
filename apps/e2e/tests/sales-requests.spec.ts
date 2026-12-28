// Sales asks for something special on a pump; engineering finds it under Engineering and answers.
import { test, expect, createProject, addPump, uniqueName } from './fixtures';

test('a special request is answered from the Engineering tab', async ({ page }) => {
  const project = uniqueName('E2E request');
  const title = uniqueName('Duplex shaft');
  await createProject(page, project);
  await addPump(page);
  await page.getByRole('button', { name: /^Menu/ }).click();
  await page.getByRole('menuitemradio', { name: /Full detail/ }).click();
  const card = page.getByRole('region', { name: 'Special requests' });
  await card.getByRole('button', { name: 'New request' }).click();
  await card.getByLabel('Request', { exact: true }).fill(title);
  await card.getByRole('button', { name: 'Submit for review' }).click();
  await expect(card.getByText('In review')).toBeVisible();

  const main = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Engineering/ });
  await expect(main).toContainText('in review');
  await main.click();
  await expect(page.getByRole('heading', { name: 'Sales requests', level: 1 })).toBeVisible();
  const item = page.getByRole('listitem').filter({ hasText: title });
  await expect(item.getByRole('link', { name: project })).toBeVisible();
  await expect(item).toContainText('100.0 m³/h at 50.0 m');
  await item.getByRole('button', { name: 'Respond' }).click();
  await item.getByLabel('Price adder').fill('450');
  await item.getByLabel('Lead time adder, weeks').fill('2');
  await item.getByRole('button', { name: 'Approve' }).click();

  const answered = page.locator('details', { hasText: 'Answered' }).getByRole('listitem').filter({ hasText: title });
  await expect(answered).toContainText('Price adder 450.00');
  await expect(page.getByRole('region', { name: 'In review' }).getByText(title)).toHaveCount(0);
});
