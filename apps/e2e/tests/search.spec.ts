import { test, expect, uniqueName } from './fixtures';

/** The search never hides a cavitating pump among good ones, and answers for the certifications of the job. */
test('search results separate pumps short of NPSH and answer for certifications', async ({ page, request }) => {
  const api = process.env.E2E_API_URL ?? 'http://localhost:3001';
  const res = await request.post(`${api}/api/projects`, { data: { name: uniqueName('Honest search'), certifications: ['NSF61', 'FM'] } });
  expect(res.ok()).toBeTruthy();
  const { id } = await res.json();

  await page.goto(`/projects/${id}/select`);
  await page.getByLabel(/^Flow/).fill('120');
  await page.getByLabel(/^Head/).fill('45');
  await page.getByRole('button', { name: /^search pumps$/i }).click();
  await expect(page.getByRole('heading', { name: /^Recommended/ })).toBeVisible();
  await expect(page.getByText('Can meet certifications').filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText(/Cannot meet FM: OH2 is not a fire pump type/).filter({ visible: true }).first()).toBeVisible();

  await page.getByLabel(/^NPSH available/).fill('0.5');
  await page.getByRole('button', { name: /^search pumps$/i }).click();
  await expect(page.getByRole('heading', { name: /^Not enough NPSH/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Recommended/ })).toHaveCount(0);
});
